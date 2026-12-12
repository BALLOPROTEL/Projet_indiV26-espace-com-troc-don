import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ListingStatus } from '../../generated/prisma';
import type { ListingsService } from './listings.service';
import { ModerationController } from './moderation.controller';

describe('ModerationController actor', () => {
  const listings = { approve: jest.fn(), reject: jest.fn(), findForModeration: jest.fn(), findModerationDecisions: jest.fn() };
  const controller = new ModerationController(listings as unknown as ListingsService);
  const reviewedUpdatedAt = '2026-12-11T00:00:00.000Z';
  const request = { headers: {}, user: { sub: 'jwt-sub', roles: ['MODERATOR'] } };
  beforeEach(() => jest.clearAllMocks());

  it('uses the JWT subject rather than an actor field from the request body', () => {
    const approval = { reviewedUpdatedAt, actorId: 'forged' };
    const rejection = { reviewedUpdatedAt, reason: 'Valid reason', actorId: 'forged' };
    controller.approve('listing-1', approval, request);
    controller.reject('listing-1', rejection, request);
    expect(listings.approve).toHaveBeenCalledWith('listing-1', reviewedUpdatedAt, 'jwt-sub');
    expect(listings.reject).toHaveBeenCalledWith('listing-1', rejection, 'jwt-sub');
  });

  it('preserves the default and explicit moderation status filters', () => {
    controller.findForModeration({});
    controller.findForModeration({ status: ListingStatus.REJECTED });
    expect(listings.findForModeration).toHaveBeenNthCalledWith(1, ListingStatus.PENDING);
    expect(listings.findForModeration).toHaveBeenNthCalledWith(2, ListingStatus.REJECTED);
  });

  it('delegates read-only audit lookup with exact listing and limit', () => {
    const rows = [{ id: 'decision-1' }];
    listings.findModerationDecisions.mockReturnValue(rows);
    expect(controller.findDecisions('listing-1', '10')).toEqual(rows);
    expect(listings.findModerationDecisions).toHaveBeenCalledWith('listing-1', 10);
  });

  it('uses the default only when the query parameter is absent', () => {
    controller.findDecisions('listing-1', undefined);
    expect(listings.findModerationDecisions).toHaveBeenCalledWith('listing-1', 50);
  });

  it.each(['invalid', '1.5', '', ' 1', '1e2', '0000', ['1', '2'], null, NaN])('rejects malformed raw audit limit %p', limit => {
    expect(() => controller.findDecisions('listing-1', limit)).toThrow(BadRequestException);
    expect(listings.findModerationDecisions).not.toHaveBeenCalled();
  });

  it('refuses missing authentication before invoking the service', () => {
    expect(() => controller.approve('listing-1', { reviewedUpdatedAt }, { headers: {} }))
      .toThrow(UnauthorizedException);
    expect(() => controller.reject('listing-1', { reviewedUpdatedAt, reason: 'Valid reason' }, { headers: {} }))
      .toThrow(UnauthorizedException);
    expect(listings.approve).not.toHaveBeenCalled();
    expect(listings.reject).not.toHaveBeenCalled();
  });
});
