import { BadRequestException } from '@nestjs/common';
import { ListingOperationType } from '../../generated/prisma';
import {
  MAX_LISTING_IMAGES,
  MarketplaceRulesService,
} from './marketplace-rules.service';

describe('Catalog publication rules', () => {
  const rules = new MarketplaceRulesService();
  const wishes = ['Console', 'Tablette', 'Écran', 'Clavier', 'Casque'];

  it('accepts a donation with 5 images and no trade wish', () => {
    expect(
      rules.validatePublicationAssets(
        ListingOperationType.DONATION,
        5,
        [],
      ),
    ).toEqual([]);
  });

  it('accepts a trade with 5 distinct normalized wishes', () => {
    expect(
      rules.validatePublicationAssets(
        ListingOperationType.TRADE,
        5,
        wishes,
      ),
    ).toEqual(wishes);
  });

  it('rejects duplicate wishes after trim/case normalization', () => {
    expect(() =>
      rules.validateTradeWishes(ListingOperationType.TRADE, [
        'Console',
        ' console ',
        'Écran',
        'Clavier',
        'Casque',
      ]),
    ).toThrow(BadRequestException);
  });

  it('rejects galleries outside 5 to 8 images', () => {
    expect(() =>
      rules.validatePublicationAssets(
        ListingOperationType.DONATION,
        MAX_LISTING_IMAGES + 1,
        [],
      ),
    ).toThrow(BadRequestException);
  });

  it('preserves first occurrence and uses locale-independent case folding', () => {
    expect(
      rules.normalizeTradeWishes([' Nintendo Switch ', '', 'Steam Deck', 'nintendo switch', '  ', 'I', 'i']),
    ).toEqual(['Nintendo Switch', 'Steam Deck', 'I']);
  });

  it.each([4, 9, 5.5])('rejects invalid gallery size %s', (count) => {
    expect(() =>
      rules.validatePublicationAssets(ListingOperationType.DONATION, count, []),
    ).toThrow(BadRequestException);
  });

  it('rejects more than ten distinct trade wishes', () => {
    expect(() =>
      rules.validateTradeWishes(
        ListingOperationType.TRADE,
        Array.from({ length: 11 }, (_, index) => `Wish ${index}`),
      ),
    ).toThrow(BadRequestException);
  });

  it('forbids trade wishes on donations', () => {
    expect(() =>
      rules.validateTradeWishes(ListingOperationType.DONATION, ['Console']),
    ).toThrow(BadRequestException);
  });

  it('accepts the upper valid limits of eight images and ten distinct wishes', () => {
    const maximumWishes = Array.from({ length: 10 }, (_, index) => `Wish ${index}`);
    expect(
      rules.validatePublicationAssets(ListingOperationType.TRADE, 8, maximumWishes),
    ).toEqual(maximumWishes);
  });
});
