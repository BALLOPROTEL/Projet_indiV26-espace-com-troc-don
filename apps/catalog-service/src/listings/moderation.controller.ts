import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ListingStatus } from '../../generated/prisma';
import { AppRole } from '../auth/app-role.enum';
import { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { ApproveListingDto } from './dto/approve-listing.dto';
import { ModerationQueryDto } from './dto/moderation-query.dto';
import { RejectListingDto } from './dto/reject-listing.dto';
import { ListingsService } from './listings.service';

@ApiTags('moderation')
@ApiBearerAuth()
@Roles(AppRole.MODERATOR, AppRole.ADMIN)
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('moderation/listings')
export class ModerationController {
  constructor(private readonly listings: ListingsService) {}

  @Get()
  @ApiOperation({
    summary: 'Lister les annonces par statut pour modération',
  })
  findForModeration(@Query() query: ModerationQueryDto) {
    return this.listings.findForModeration(
      query.status ?? ListingStatus.PENDING,
    );
  }

  @Get(':id/decisions')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Consulter les décisions de modération d’une annonce' })
  findDecisions(
    @Param('id') id: string,
    @Query('limit') limit: unknown,
  ) {
    // Keep the raw query value: global numeric transformation can turn invalid
    // input into NaN before a default pipe sees it. Only absence gets a default.
    if (limit === undefined) {
      return this.listings.findModerationDecisions(id, 50);
    }
    if (typeof limit !== 'string' || !/^[0-9]{1,3}$/.test(limit)) {
      throw new BadRequestException('Audit limit must be an integer between 1 and 100');
    }
    return this.listings.findModerationDecisions(id, Number(limit));
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Approuver une annonce PENDING' })
  approve(
    @Param('id') id: string,
    @Body() input: ApproveListingDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.listings.approve(id, input.reviewedUpdatedAt, this.actor(request));
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rejeter une annonce PENDING' })
  reject(
    @Param('id') id: string,
    @Body() input: RejectListingDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.listings.reject(id, input, this.actor(request));
  }

  private actor(request: AuthenticatedRequest): string {
    if (!request.user?.sub) {
      throw new UnauthorizedException('Authenticated moderator is missing');
    }
    return request.user.sub;
  }
}
