/* eslint-disable @next/next/no-img-element */
'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { listingAssetUrl, listingsApi, marketplaceApi } from '../lib/api';
import type { Listing, MarketplaceProposal, MarketplaceTransaction } from '../lib/types';
import { useAuth } from './auth-provider';
import { archivedRequestContext, exchangeActivity, transactionPerspective } from '../lib/member-activity';

const proposalStatus: Record<MarketplaceProposal['status'], string> = {
  PENDING: 'En attente',
  ACCEPTED: 'Acceptée',
  REJECTED: 'Refusée',
  CANCELLED: 'Annulée',
};

export function MarketplaceDashboard({ onListingsRefresh }: { onListingsRefresh?: () => Promise<void> }) {
  const { ready, authenticated, getToken, subject } = useAuth();
  const [received, setReceived] = useState<MarketplaceProposal[]>([]);
  const [sent, setSent] = useState<MarketplaceProposal[]>([]);
  const [transactions, setTransactions] = useState<MarketplaceTransaction[]>([]);
  const [listings, setListings] = useState<Record<string, Listing>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const token = await getToken();
    const [incoming, outgoing, active] = await Promise.all([
      marketplaceApi.received(token),
      marketplaceApi.mine(token),
      marketplaceApi.transactions(token),
    ]);
    setReceived(incoming);
    setSent(outgoing);
    setTransactions(active);
    const ids = new Set<string>();
    for (const proposal of [...incoming, ...outgoing]) {
      ids.add(proposal.targetListingId);
      if (proposal.offeredListingId) ids.add(proposal.offeredListingId);
    }
    for (const transaction of active) {
      ids.add(transaction.targetListingId);
      if (transaction.offeredListingId) ids.add(transaction.offeredListingId);
    }
    const pairs = await Promise.all([...ids].map(async (id) => {
      try {
        const detail = await listingsApi.publicById(id);
        return [id, detail] as const;
      } catch {
        return null; // Historical or no-longer-public listing; never expose a private Catalog record.
      }
    }));
    setListings(Object.fromEntries(pairs.filter((item): item is readonly [string, Listing] => item !== null)));
  }, [getToken]);

  useEffect(() => {
    if (!ready || !authenticated) return;
    let active = true;
    // Schedule the API refresh after the initial effect; avoid synchronous
    // cascading state updates during React's effect execution.
    void getToken()
      .then(() => {
        if (active) return refresh();
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Impossible de charger les échanges.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [ready, authenticated, refresh]);

  if (!ready || !authenticated) return null;

  async function execute(id: string, action: 'accept' | 'reject' | 'confirm') {
    if (busy) return;
    setBusy(id);
    setError(null);
    setNotice(null);
    try {
      const token = await getToken();
      if (action === 'accept') await marketplaceApi.accept(token, id);
      if (action === 'reject') await marketplaceApi.reject(token, id);
      const confirmation = action === 'confirm' ? await marketplaceApi.confirm(token, id) : null;
      // Once the API mutation succeeds, a transient refresh failure must not
      // present the committed action as a failure (and invite a conflicting retry).
      setNotice(action === 'reject' ? 'Proposition refusée.' : action === 'accept'
        ? 'Proposition acceptée. Les deux participants doivent confirmer la remise.'
        : confirmation?.status === 'COMPLETED'
          ? 'Remise terminée. Retrouvez-la dans votre historique.'
          : 'Confirmation enregistrée. En attente de celle de l’autre participant.');
      try {
        await refresh();
        await onListingsRefresh?.();
      } catch {
        setError('Opération enregistrée, mais impossible d’actualiser les échanges. Cliquez sur Actualiser.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Opération impossible.');
    } finally {
      setBusy(null);
    }
  }

  return <MarketplaceActivityView
    activity={exchangeActivity(received, sent, transactions, subject ?? '')}
    subject={subject ?? ''} listings={listings} loading={loading} busy={busy}
    notice={notice} error={error} onAction={(id, action) => void execute(id, action)}
    onRefresh={() => {
      setLoading(true);
      setError(null);
      void refresh().then(() => onListingsRefresh?.()).catch((e: unknown) => {
        setError(e instanceof Error ? e.message : 'Erreur de chargement.');
      }).finally(() => setLoading(false));
    }}
  />;
}

type ActivityAction = 'accept' | 'reject' | 'confirm';

export function MarketplaceActivityView({ activity, subject, listings, loading, busy,
  notice, error, onAction, onRefresh }: {
  activity: ReturnType<typeof exchangeActivity>;
  subject: string;
  listings: Record<string, Listing>;
  loading: boolean;
  busy: string | null;
  notice: string | null;
  error: string | null;
  onAction: (id: string, action: ActivityAction) => void;
  onRefresh: () => void;
}) {
  const { counts } = activity;

  function listingPreview(id: string) {
    const item = listings[id];
    return (
      <div className="marketplace-preview">
        {item?.images[0] ? <img src={listingAssetUrl(item.images[0].contentUrl)} alt={item.title} loading="lazy" decoding="async" /> : null}
        <Link href={`/annonces/${encodeURIComponent(id)}`}>
          {item?.title ?? `Annonce ${id.slice(0, 8)}`}
        </Link>
      </div>
    );
  }

  function proposalCard(proposal: MarketplaceProposal, incoming: boolean) {
    return (
      <article className="marketplace-entry" key={proposal.id}>
        <div className="marketplace-entry__heading">
          <strong>{proposal.type === 'DONATION_REQUEST'
            ? incoming ? 'Don demandé par un membre' : 'Don que je demande'
            : incoming ? 'Troc proposé par un membre' : 'Troc que je propose'}</strong>
          <span className="status">{proposalStatus[proposal.status]}</span>
        </div>
        <div className="marketplace-compare">
          <div><span className="eyebrow">{incoming ? 'Mon objet' : 'Objet souhaité'}</span>{listingPreview(proposal.targetListingId)}</div>
          {proposal.offeredListingId ? (
            <div><span className="eyebrow">{incoming ? 'Objet proposé en retour' : 'Mon objet proposé'}</span>{listingPreview(proposal.offeredListingId)}</div>
          ) : <div><span className="eyebrow">Sans contrepartie</span><p>Don gratuit</p></div>}
        </div>
        {proposal.message ? <p className="quiet-note">Message : {proposal.message}</p> : null}
        {incoming && proposal.status === 'PENDING' ? (
          <div className="marketplace-entry__buttons">
            <button type="button" className="button button--small" disabled={busy !== null}
              onClick={() => onAction(proposal.id, 'accept')}>
              {busy === proposal.id ? 'En cours…' : 'Accepter'}
            </button>
            <button type="button" className="button button--quiet button--small" disabled={busy !== null}
              onClick={() => onAction(proposal.id, 'reject')}>Refuser</button>
          </div>
        ) : null}
      </article>
    );
  }

  function archivedCard(proposal: MarketplaceProposal, incoming: boolean) {
    const title = proposal.type === 'DONATION_REQUEST' ? 'Demande de don' : 'Proposition de troc';
    const date = proposal.resolvedAt ?? proposal.updatedAt;
    return (
      <article className="marketplace-entry member-archive" key={proposal.id}
        data-proposal-id={proposal.id} data-direction={incoming ? 'received' : 'sent'}
        data-state={proposal.status}>
        <div className="marketplace-entry__heading">
          <strong>{title} {incoming ? 'reçue' : 'envoyée'}</strong>
          <span className="status">{proposalStatus[proposal.status]}</span>
        </div>
        <p className="quiet-note">{incoming ? 'Un membre vous avait adressé cette demande.' : 'Vous aviez adressé cette demande au propriétaire.'}</p>
        <p><Link href={'/annonces/' + encodeURIComponent(proposal.targetListingId)}>
          {listings[proposal.targetListingId]?.title ?? 'Objet de la demande'}
        </Link>{proposal.offeredListingId ? <> · Contrepartie : <Link href={'/annonces/' + encodeURIComponent(proposal.offeredListingId)}>
          {listings[proposal.offeredListingId]?.title ?? 'Objet proposé'}
        </Link></> : null}</p>
        {date ? <p className="quiet-note">Demande clôturée le {new Date(date).toLocaleDateString('fr-FR')}</p> : null}
        <p className="member-archive__context">{archivedRequestContext(proposal, listings[proposal.targetListingId], activity.history)}</p>
        {proposal.message ? <p className="quiet-note">Message initial : {proposal.message}</p> : null}
      </article>
    );
  }

  function transactionCard(transaction: MarketplaceTransaction) {
    const p = transactionPerspective(transaction, subject);
    if (!p) return null;
    const complete = transaction.status === 'COMPLETED';
    const ongoing = transaction.status === 'IN_PROGRESS';
    const label = p.kind === 'trade'
      ? complete ? 'Troc réalisé' : 'Troc'
      : p.kind === 'given' ? complete ? 'Don effectué' : 'Don à remettre'
        : complete ? 'Don reçu' : 'Don à recevoir';
    return (
      <article className="marketplace-entry member-transaction" key={transaction.id}
        data-transaction-id={transaction.id} data-direction={p.kind} data-state={transaction.status}>
        <div className="marketplace-entry__heading">
          <strong>{label}</strong>
          <span className="status">{complete ? 'Terminé' : ongoing ? 'Acceptée · Remise en cours' : 'Annulé'}</span>
        </div>
        <div className="marketplace-compare">
          {p.outgoingId ? <div><span className="eyebrow">{complete ? p.kind === 'trade' ? 'Objet remis' : 'Objet donné' : 'Objet à remettre'}</span>{listingPreview(p.outgoingId)}</div> : null}
          {p.incomingId ? <div><span className="eyebrow">{complete ? 'Objet reçu' : 'Objet à recevoir'}</span>{listingPreview(p.incomingId)}</div> : null}
        </div>
        {complete && transaction.completedAt ? <p className="quiet-note">Finalisé le {new Date(transaction.completedAt).toLocaleDateString('fr-FR')}</p> : null}
        {activity.previousAttempts[transaction.id]?.length ? (
          <details className="member-archive__context">
            <summary>Demandes précédentes ({activity.previousAttempts[transaction.id].length})</summary>
            <p>Cette transaction a abouti. Les tentatives précédentes sont conservées pour consultation.</p>
            <ul>{activity.previousAttempts[transaction.id].map(attempt =>
              <li key={attempt.id}>{proposalStatus[attempt.status]} · {new Date(attempt.resolvedAt ?? attempt.updatedAt).toLocaleDateString('fr-FR')}</li>
            )}</ul>
          </details>
        ) : null}
        <p className="quiet-note">Votre confirmation : {p.mine ? 'reçue' : 'en attente'} · Autre participant : {p.other ? 'confirmé' : 'en attente'}</p>
        {ongoing && !p.mine ? <button type="button" className="button button--small" disabled={busy !== null}
          onClick={() => onAction(transaction.id, 'confirm')}>Confirmer la remise</button> : null}
        {ongoing && p.mine ? <p className="quiet-note">Vous avez confirmé. En attente de l’autre participant.</p> : null}
      </article>
    );
  }

  return (
    <section className="marketplace-dashboard" aria-label="Mes dons et trocs">
      <div className="section-heading section-heading--compact">
        <div><span className="eyebrow">Échanges entre membres</span><h2>Mes dons et trocs</h2></div>
        <button type="button" className="button button--quiet button--small" onClick={onRefresh} disabled={loading || busy !== null}>Actualiser</button>
      </div>
      <p className="marketplace-dashboard__help">
        Suivez vos actions en cours et vos échanges réellement terminés, sans compter deux fois une demande acceptée.
      </p>
      <div className="member-activity-metrics" aria-label="Bilan de mes échanges">
        {[
          ['Dons effectués', counts.given], ['Dons reçus', counts.received],
          ['Trocs réalisés', counts.trade], ['Remises en cours', activity.ongoing.length],
        ].map(([label, count]) => <article key={label}><strong>{loading ? '…' : count}</strong><span>{label}</span></article>)}
      </div>
      <nav className="marketplace-dashboard__shortcuts" aria-label="Accès rapide dans mes échanges">
        <a href="#echanges-recus">À répondre <span>{loading ? '…' : activity.pendingReceived.length}</span></a>
        <a href="#echanges-envoyes">En attente <span>{loading ? '…' : activity.pendingSent.length}</span></a>
        <a href="#echanges-remises">À confirmer <span>{loading ? '…' : counts.toConfirm}</span></a>
        <a href="#echanges-historique">Transactions <span>{loading ? '…' : activity.history.length}</span></a>
        <a href="#echanges-demandes-historique">Anciennes demandes <span>{loading ? '…' : activity.archived.length}</span></a>
        <Link href="/messages">Messages privés <span>↗</span></Link>
      </nav>
      {notice ? <p role="status" className="notice notice--success">{notice}</p> : null}
      {error ? <p role="alert" className="notice notice--error">{error}</p> : null}
      {loading ? <p role="status">Actualisation de vos demandes…</p> : null}
      {activity.unmatchedAccepted.length ? <p role="status" className="notice">
        {activity.unmatchedAccepted.length} demande(s) acceptée(s) dont la remise n’est pas encore chargée. Actualisez pour vérifier.
      </p> : null}
      <div className="marketplace-dashboard__grid">
        <section id="echanges-recus" aria-labelledby="echanges-recus-titre">
          <h3 id="echanges-recus-titre">Demandes reçues ({activity.pendingReceived.length})</h3>
          <p className="marketplace-dashboard__section-note">Réponses à donner uniquement.</p>
          {activity.pendingReceived.map(p => proposalCard(p, true))}
          {!loading && !activity.pendingReceived.length ? <p className="quiet-note">Aucune demande à traiter.</p> : null}
        </section>
        <section id="echanges-envoyes" aria-labelledby="echanges-envoyes-titre">
          <h3 id="echanges-envoyes-titre">Mes demandes envoyées ({activity.pendingSent.length})</h3>
          <p className="marketplace-dashboard__section-note">En attente de réponse uniquement.</p>
          {activity.pendingSent.map(p => proposalCard(p, false))}
          {!loading && !activity.pendingSent.length ? <p className="quiet-note">Aucune demande en attente.</p> : null}
        </section>
      </div>
      <section className="marketplace-transactions" id="echanges-remises" aria-labelledby="echanges-remises-titre">
        <h3 id="echanges-remises-titre">Remises en cours ({activity.ongoing.length})</h3>
        <p className="marketplace-dashboard__section-note">Confirmez uniquement lorsqu’une remise a réellement eu lieu.</p>
        <div className="marketplace-dashboard__grid">{activity.ongoing.map(transactionCard)}</div>
        {!loading && !activity.ongoing.length ? <p className="quiet-note">Aucune remise en cours.</p> : null}
      </section>
      <section className="marketplace-transactions" id="echanges-historique" aria-labelledby="echanges-historique-titre">
        <h3 id="echanges-historique-titre">Historique des transactions ({activity.history.length})</h3>
        <p className="marketplace-dashboard__section-note">Vos dons effectués, dons reçus, trocs réalisés et remises annulées.</p>
        <div className="marketplace-dashboard__grid">{activity.history.map(transactionCard)}</div>
        {!loading && !activity.history.length ? <p className="quiet-note">Aucune transaction dans l’historique.</p> : null}
      </section>
      <section id="echanges-demandes-historique" aria-labelledby="echanges-demandes-historique-titre">
        <h3 id="echanges-demandes-historique-titre">Anciennes demandes sans remise ({activity.archived.length})</h3>
        <p className="marketplace-dashboard__section-note">Demandes refusées ou annulées qui n’ont pas abouti à une transaction entre les mêmes participants pour les mêmes objets.</p>
        <div className="marketplace-dashboard__grid">{activity.archived.map(({proposal, incoming}) => archivedCard(proposal, incoming))}</div>
        {!loading && !activity.archived.length ? <p className="quiet-note">Aucune demande clôturée sans remise.</p> : null}
      </section>
    </section>
  );
}
