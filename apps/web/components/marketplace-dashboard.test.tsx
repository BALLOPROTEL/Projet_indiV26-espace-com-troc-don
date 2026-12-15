import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MarketplaceActivityView } from './marketplace-dashboard';
import { exchangeActivity } from '../lib/member-activity';
import type { Listing, MarketplaceProposal, MarketplaceTransaction } from '../lib/types';

// The presentation component is tested independently of Keycloak session orchestration.
vi.mock('./auth-provider', () => ({ useAuth: vi.fn() }));

const object = (id: string, availabilityStatus: Listing['availabilityStatus'] = 'AVAILABLE'): Listing => ({
  id, ownerId:'owner', title:'Objet '+id, description:'Objet utile',
  operationType:'DONATION', status:'APPROVED', availabilityStatus, moderationReason:null,
  createdAt:'2026-12-14', updatedAt:'2026-12-15', tradeWishes:[],
  images:[{id:'image-'+id,position:0,mimeType:'image/jpeg',sizeBytes:123,contentUrl:'/api/listings/'+id+'/images/1/content'}],
});
const request = (id: string, status: MarketplaceProposal['status'], targetListingId = 'a',
  offeredListingId: string | null = null): MarketplaceProposal => ({
  id, status, targetListingId, requesterId:'requester', type:offeredListingId ? 'TRADE_OFFER':'DONATION_REQUEST',
  offeredListingId, message:'Message de test', resolvedAt:'2026-12-14', createdAt:'2026-12-14', updatedAt:'2026-12-14',
});
const tx = (id: string, status: MarketplaceTransaction['status'], offeredListingId: string | null = null): MarketplaceTransaction => ({
  id, proposalId:id, targetListingId:'a', offeredListingId, ownerId:'owner', requesterId:'requester',
  status, ownerConfirmedAt:status==='COMPLETED'?'2026-12-15':null,
  requesterConfirmedAt:status==='COMPLETED'?'2026-12-15':null,
  completedAt:status==='COMPLETED'?'2026-12-15':null, createdAt:'2026-12-14',
});
const listings = {a:object('a','COMPLETED'), b:object('b'), c:object('c')};
function render(subject: string, received: MarketplaceProposal[], sent: MarketplaceProposal[], transactions: MarketplaceTransaction[],
  extra: Partial<Parameters<typeof MarketplaceActivityView>[0]> = {}) {
  return renderToStaticMarkup(<MarketplaceActivityView subject={subject} listings={listings}
    activity={exchangeActivity(received,sent,transactions,subject)} loading={false} busy={null}
    error={null} notice={null} onAction={vi.fn()} onRefresh={vi.fn()} {...extra} />);
}
describe('member activity view', () => {
  it('distinguishes old refusal from actual completed donation for both participants', () => {
    const old = request('old','REJECTED');
    const accepted = request('actual','ACCEPTED');
    const actual = tx('actual','COMPLETED');
    const giver = render('owner',[old,accepted],[],[actual]);
    const receiver = render('requester',[],[old,accepted],[actual]);
    expect(giver).toContain('Don effectué');
    expect(receiver).toContain('Don reçu');
    expect(giver).not.toContain('Demande de don reçue');
    expect(receiver).not.toContain('Demande de don envoyée');
    for (const html of [giver,receiver]) {
      expect(html).toContain('Demandes précédentes (1)');
      expect(html).toContain('<details');
      expect(html).toContain('Refusée');
      expect(html).not.toContain('data-proposal-id="old"');
      expect(html).not.toContain('data-proposal-id="actual"');
      expect(html).toContain('data-state="COMPLETED"');
      expect(html).toContain('Anciennes demandes sans remise (0)');
      expect(html).not.toContain('Confirmer la remise');
    }
  });
  it('keeps a genuine refusal for another recipient in the separate archive', () => {
    const old = {...request('old','REJECTED'), requesterId:'another-member'};
    const html = render('owner',[old,request('actual','ACCEPTED')],[],[tx('actual','COMPLETED')]);
    expect(html).toContain('Anciennes demandes sans remise (1)');
    expect(html).toContain('data-proposal-id="old"');
    expect(html).toContain('Cet objet a été attribué');
    expect(html).not.toContain('Demandes précédentes (1)');
  });
  it('renders available actions, pending sent offers and ongoing handovers', () => {
    const html = render('owner',[request('new','PENDING','b','c')],[request('sent','PENDING','c')],
      [tx('ongoing','IN_PROGRESS','b')],{notice:'Action enregistrée'});
    expect(html).toContain('Accepter');
    expect(html).toContain('Refuser');
    expect(html).toContain('Confirmer la remise');
    expect(html).toContain('Objet à remettre');
    expect(html).toContain('Objet à recevoir');
    expect(html).toContain('Troc proposé par un membre');
    expect(html).toContain('Don que je demande');
    expect(html).toContain('Action enregistrée');
  });
  it('shows reversed trade direction and waits for the other member after confirmation', () => {
    const html=render('requester',[],[],[
      {...tx('active','IN_PROGRESS','b'),requesterConfirmedAt:'2026-12-15'},
      tx('done','COMPLETED','b'),tx('cancel','CANCELLED')]);
    expect(html).toContain('Troc réalisé');
    expect(html).toContain('Objet remis');
    expect(html).toContain('Vous avez confirmé');
    expect(html).toContain('Annulé');
    expect(html).not.toContain('Confirmer la remise');
  });
  it('renders empty, loading, error, and unmatched accepted states', () => {
    expect(render('owner',[],[],[])).toContain('Aucune remise en cours');
    const html=render('requester',[],[request('missing','ACCEPTED')],[],{loading:true,error:'Service indisponible'});
    expect(html).toContain('Service indisponible');
    expect(html).toContain('Actualisation de vos demandes');
    expect(html).toContain('dont la remise n’est pas encore chargée');
  });
  it('keeps archive dates, trade counterpart and fallback when listing is missing', () => {
    const html=render('requester',[],[request('cancel','CANCELLED','missing','c')],[],{listings:{}});
    expect(html).toContain('Proposition de troc envoyée');
    expect(html).toContain('Objet de la demande');
    expect(html).toContain('Objet proposé');
    expect(html).toContain('Annulée');
    expect(html).toContain('Disponibilité actuelle non confirmée');
    expect(html).toContain('Message initial');
  });
});
