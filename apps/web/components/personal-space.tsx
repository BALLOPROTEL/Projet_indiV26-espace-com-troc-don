/* eslint-disable @next/next/no-img-element */
'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { listingsApi, listingAssetUrl } from '../lib/api';
import { PUBLICATION_STEPS, validateWizardStep } from '../lib/publication-wizard';
import { workspaceSectionFromHash } from '../lib/workspace-navigation';
import { canEditListing } from '../lib/presentation';
import { listingCounts, listingState } from '../lib/member-activity';
import {
  createBlankListingInput,
  MAX_IMAGES,
  MAX_WISHES,
  MIN_WISHES,
  normalizedListingInput,
  padWishes,
  validatePublicationDraft,
} from '../lib/publication';
import type {
  Listing,
  ListingCondition,
  ListingInput,
  ListingOperationType,
} from '../lib/types';
import { useAuth } from './auth-provider';
import { EmptyState } from './empty-state';
import { AccountShell } from './account-shell';
import { MarketplaceDashboard } from './marketplace-dashboard';

type PersonalSpaceView = 'all' | 'publish' | 'listings' | 'exchanges';

export function PersonalSpace({ view = 'all' }: { view?: PersonalSpaceView }) {
  const {
    ready,
    authenticated,
    username,
    roles,
    hasAnyRole,
    login,
    logout,
    getToken,
  } = useAuth();

  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<ListingInput>(createBlankListingInput);
  const [createImages, setCreateImages] = useState<File[]>([]);
  const [pendingCreateId, setPendingCreateId] =
    useState<string | null>(null);
  const [createImageInputKey, setCreateImageInputKey] =
    useState(0);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [editForm, setEditForm] =
    useState<ListingInput>(createBlankListingInput);
  const [editImages, setEditImages] = useState<File[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const loadMine = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    setLoading(true);

    try {
      const token = await getToken();
      const data = await listingsApi.mine(token);
      setListings(data);
      setError(null);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Impossible de charger vos annonces.',
      );
    } finally {
      setLoading(false);
    }
  }, [authenticated, getToken]);

  useEffect(() => {
    if (!ready || !authenticated) {
      return;
    }

    let active = true;

    void getToken()
      .then((token) => listingsApi.mine(token))
      .then((data) => {
        if (active) {
          setListings(data);
          setError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setError(
            reason instanceof Error
              ? reason.message
              : 'Impossible de charger vos annonces.',
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [ready, authenticated, getToken]);

  // Keycloak initialization is asynchronous: at first paint this page can
  // render only PageLoading, so the browser may process /espace#mes-echanges
  // before that target exists. Re-apply the fragment after member content mounts.
  useEffect(() => {
    if (!ready || !authenticated) return;
    const target = workspaceSectionFromHash(window.location.hash);
    if (!target) return;
    // A document-wide smooth-scroll rule and Next.js initial restoration can
    // leave a deep-linked section below the viewport even after Keycloak
    // resolves. Recheck visibility after route hydration, without forcing
    // a jump for sections already readable on screen.
    let userInteracted = false;
    let frame = 0;
    let retry = 0;
    let lateRetry = 0;
    const cancelPending = () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(retry);
      window.clearTimeout(lateRetry);
    };
    // Never snap back after a person scrolls, taps or uses the keyboard.
    const cancelOnUserInput = () => {
      userInteracted = true;
      cancelPending();
    };
    const restore = () => {
      if (userInteracted || workspaceSectionFromHash(window.location.hash) !== target) return;
      const section = document.getElementById(target);
      if (!section) return;
      const top = section.getBoundingClientRect().top;
      if (top < 64 || top > Math.min(window.innerHeight * 0.6, 550)) {
        section.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
      }
    };
    window.addEventListener('wheel', cancelOnUserInput, { passive: true });
    window.addEventListener('touchstart', cancelOnUserInput, { passive: true });
    window.addEventListener('pointerdown', cancelOnUserInput, { passive: true });
    window.addEventListener('keydown', cancelOnUserInput);
    frame = window.requestAnimationFrame(restore);
    retry = window.setTimeout(restore, 450);
    lateRetry = window.setTimeout(restore, 1100);
    return () => {
      cancelPending();
      window.removeEventListener('wheel', cancelOnUserInput);
      window.removeEventListener('touchstart', cancelOnUserInput);
      window.removeEventListener('pointerdown', cancelOnUserInput);
      window.removeEventListener('keydown', cancelOnUserInput);
    };
  }, [ready, authenticated]);

  async function createListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (savingRef.current) {
      return;
    }

    setFeedback(null);
    setError(null);

    const validationError = validatePublicationDraft(
      form,
      createImages,
      0,
    );

    if (validationError) {
      setError(validationError);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let draftId = pendingCreateId;

    try {
      const token = await getToken();

      if (draftId) {
        await listingsApi.update(
          token,
          draftId,
          normalizedListingInput(form),
        );
      } else {
        const created = await listingsApi.create(
          token,
          normalizedListingInput(form),
        );
        draftId = created.id;
        setPendingCreateId(created.id);
      }

      await listingsApi.replaceImages(
        token,
        draftId,
        createImages,
      );

      setPendingCreateId(null);
      setForm(createBlankListingInput());
      setCreateImages([]);
      setCreateImageInputKey((current) => current + 1);
      setFeedback(
        'Annonce complète déposée. Elle attend maintenant la relecture de la réserve.',
      );
      await loadMine();
    } catch (reason) {
      if (draftId) {
        await loadMine();
        setError(
          'La fiche existe déjà mais sa galerie n’a pas été enregistrée complètement. Corrigez si nécessaire puis réessayez : le même brouillon sera réutilisé.',
        );
      } else {
        setError(
          reason instanceof Error
            ? reason.message
            : 'Impossible de déposer cette annonce.',
        );
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  function startEditing(listing: Listing) {
    const labels = listing.tradeWishes.map((wish) => wish.label);

    if (pendingCreateId === listing.id) {
      setPendingCreateId(null);
      setForm(createBlankListingInput());
      setCreateImages([]);
      setCreateImageInputKey((current) => current + 1);
    }

    setEditing(listing);
    setEditForm({
      title: listing.title,
      description: listing.description,
      operationType: listing.operationType,
      category: listing.category ?? '',
      city: listing.city ?? '',
      condition: listing.condition ?? undefined,
      tradeWishes:
        listing.operationType === 'TRADE'
          ? padWishes(labels)
          : [],
    });
    setEditImages([]);
    setFeedback(null);
    setError(null);
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editing || savingRef.current) {
      return;
    }

    setFeedback(null);
    setError(null);

    const validationError = validatePublicationDraft(
      editForm,
      editImages,
      editing.images.length,
    );

    if (validationError) {
      setError(validationError);
      return;
    }

    savingRef.current = true;
    setSaving(true);

    try {
      const token = await getToken();

      if (editImages.length > 0) {
        await listingsApi.deleteImages(
          token,
          editing.id,
        );
      }

      await listingsApi.update(
        token,
        editing.id,
        normalizedListingInput(editForm),
      );

      if (editImages.length > 0) {
        await listingsApi.replaceImages(
          token,
          editing.id,
          editImages,
        );
      }

      setEditing(null);
      setEditImages([]);
      setFeedback(
        'Modification enregistrée. L’annonce repasse en relecture avec ses éléments enrichis.',
      );
      await loadMine();
    } catch (reason) {
      const mutationError =
        reason instanceof Error
          ? reason.message
          : 'Impossible de modifier cette annonce.';
      await loadMine();
      setError(mutationError);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (!ready) {
    return <PageLoading label="Ouverture de votre étagère…" />;
  }

  if (!authenticated) {
    return (
      <section className="gate-card">
        <span className="eyebrow">Espace membre</span>
        <h1>Votre étagère vous attend.</h1>
        <p>
          Connectez-vous pour déposer un objet, suivre sa relecture
          et corriger une annonce refusée.
        </p>
        <button
          className="button"
          type="button"
          onClick={() => void login()}
        >
          Se connecter
        </button>
      </section>
    );
  }

  const counts = listingCounts(listings);
  const viewCopy = {
    all: {
      eyebrow: 'Mon espace',
      title: `Bonjour, ${username ?? 'bienvenue'}.`,
      text: 'Un seul tableau de bord pour retrouver vos activités.',
    },
    publish: {
      eyebrow: 'Publication',
      title: 'Déposer un objet',
      text: 'Créez une annonce de don ou de troc, puis envoyez-la en modération.',
    },
    listings: {
      eyebrow: 'Mes annonces',
      title: 'Suivre mes publications',
      text: 'Retrouvez le statut de chaque annonce et corrigez celles qui le nécessitent.',
    },
    exchanges: {
      eyebrow: 'Messages & échanges',
      title: 'Suivre mes échanges',
      text: 'Retrouvez vos demandes reçues, envoyées et les remises terminées.',
    },
  }[view];

  return (
    <AccountShell
      username={username}
      active={view === 'listings' ? 'listings' : view === 'exchanges' ? 'exchanges' : view === 'publish' ? 'publish' : 'overview'}
      canModerate={hasAnyRole('MODERATOR', 'ADMIN')}
      isAdmin={roles.includes('ADMIN')}
      onLogout={() => void logout()}
      heading={
        view === 'publish'
          ? 'Publier une annonce'
          : view === 'listings'
            ? 'Mes annonces'
            : view === 'exchanges'
              ? 'Messages & échanges'
              : 'Mon espace'
      }
      description={viewCopy.text}
    >
      <div className={'workspace workspace-v3 workspace-v3--' + view}>
      <section className="workspace-intro">
        <div>
          <span className="eyebrow">{viewCopy.eyebrow}</span>
          <h1>{viewCopy.title}</h1>
        </div>
        <p>{viewCopy.text}</p>
      </section>

      {view === 'all' || view === 'listings' ? (
        <div className="member-activity-metrics" aria-label="Résumé de mes annonces">
          {[
            ['Disponibles', counts.approved], ['Réservées', counts.reserved],
            ['En modération', counts.pending], ['À corriger', counts.rejected],
            ['Terminées', counts.completed],
          ].map(([label, count]) => <article key={label}><strong>{loading ? '…' : count}</strong><span>{label}</span></article>)}
        </div>
      ) : null}
      {view === 'all' ? (
        <nav className="member-quick-actions" aria-label="Actions de mon espace">
          <Link className="button button--small" href="#publier">Proposer un objet</Link>
          <Link className="button button--quiet button--small" href="#mes-articles">Mes annonces</Link>
          <Link className="button button--quiet button--small" href="/messages">Messages privés</Link>
        </nav>
      ) : null}

      {(view === 'all' || view === 'exchanges') ? (
      <section className="workspace-v3__exchanges" id="mes-echanges" aria-label="Mes échanges">
        <MarketplaceDashboard onListingsRefresh={loadMine} />
      </section>
      ) : null}

      {(view === 'all' || view === 'publish' || view === 'listings') ? (
      <div className="workspace-grid">
        {(view === 'all' || view === 'publish') ? (
        <section className="form-panel" id="publier" aria-labelledby="workspace-publish-title">
          <span className="form-panel__index">PUBLIER</span>
          <div className="form-panel__heading">
            <span className="eyebrow">Nouvelle fiche</span>
            <h2 id="workspace-publish-title">Proposer un objet</h2>
            <p>
              Un choix à la fois. Revenez en arrière sans perdre vos réponses.
            </p>
          </div>

          <ListingForm
            key={createImageInputKey}
            wizard
            value={form}
            images={createImages}
            existingImageCount={0}
            imageInputKey={createImageInputKey}
            submitLabel={
              saving
                ? 'Dépôt en cours…'
                : pendingCreateId
                  ? 'Réessayer la galerie'
                  : 'Déposer pour relecture'
            }
            disabled={saving}
            onChange={setForm}
            onImagesChange={setCreateImages}
            onSubmit={createListing}
          />
        </section>
        ) : null}

        {(view === 'all' || view === 'listings') ? (
        <section className="shelf-panel" id="mes-articles" aria-labelledby="workspace-listings-title">
          <div className="section-heading section-heading--compact">
            <div>
              <span className="eyebrow">Suivi</span>
              <h2 id="workspace-listings-title">Mes annonces</h2>
            </div>
            <span className="counter">
              {listings.length.toString().padStart(2, '0')}
            </span>
          </div>

          <div className="feedback-stack" aria-live="polite">
            {feedback ? (
              <div className="notice notice--success" role="status">{feedback}</div>
            ) : null}
            {error ? (
              <div className="notice notice--error" role="alert">{error}</div>
            ) : null}
          </div>

          {loading ? (
            <PageLoading label="Classement des fiches…" compact />
          ) : null}

          {!loading && listings.length === 0 ? (
            <EmptyState
              eyebrow="Étagère vide"
              title="Aucune fiche à votre nom."
              text="Votre première proposition apparaîtra ici avec son statut de relecture."
            />
          ) : null}

          <div className="personal-list" aria-label="Mes annonces">
            {listings.map((listing) => {
              const published = listing.status === 'APPROVED';
              const cover = published && listing.images[0] ? listingAssetUrl(listing.images[0].contentUrl) : null;
              const state = listingState(listing);
              return (
                <article className="personal-row" key={listing.id}>
                  <div className="personal-row__thumb">
                    {cover ? <img src={cover} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">⌂</span>}
                  </div>
                  <div className="personal-row__main">
                    <div className="personal-row__meta">
                      <span>{listing.operationType === 'TRADE' ? 'Troc' : 'Don'}</span>
                      <span className={'personal-row__status personal-row__status--' + state.key}>{state.label}</span>
                    </div>
                    <h3>{published ? <Link href={'/annonces/' + listing.id}>{listing.title}</Link> : listing.title}</h3>
                    <small>Déposée le {new Date(listing.createdAt).toLocaleDateString('fr-FR')}</small>
                    {listing.status === 'REJECTED' && listing.moderationReason ? (
                      <p className="personal-row__reason"><strong>Motif du refus :</strong> {listing.moderationReason}</p>
                    ) : null}
                  </div>
                  <div className="personal-row__action">
                    {canEditListing(listing.status) ? (
                      <button className="button button--quiet button--small" type="button" onClick={() => startEditing(listing)}>Corriger</button>
                    ) : (
                      <span className="personal-row__locked">{state.key === 'completed' ? 'Historique · hors catalogue' : state.key === 'reserved' ? 'Réservée · indisponible' : 'Visible dans le catalogue'}</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
        ) : null}
      </div>
      ) : null}

      {editing ? (
        <div className="dialog-backdrop">
          <section
            className="edit-dialog edit-dialog--wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-listing-title"
          >
            <button
              className="dialog-close"
              type="button"
              aria-label="Fermer la modification"
              onClick={() => setEditing(null)}
            >
              ×
            </button>
            <span className="eyebrow">Révision</span>
            <h2 id="edit-listing-title">Corriger la fiche</h2>
            <p>
              Une modification remet automatiquement l’annonce en
              relecture. Si vous choisissez de nouvelles photos, le
              lot complet précédent sera remplacé.
            </p>
            {editing.status === 'REJECTED' && editing.moderationReason ? (
              <p className="notice notice--error" role="note">
                <strong>Motif du refus :</strong> {editing.moderationReason}
              </p>
            ) : null}

            <ListingForm
              value={editForm}
              images={editImages}
              existingImageCount={editing.images.length}
              submitLabel={
                saving
                  ? 'Enregistrement…'
                  : 'Enregistrer la correction'
              }
              disabled={saving}
              onChange={setEditForm}
              onImagesChange={setEditImages}
              onSubmit={saveEdit}
            />
          </section>
        </div>
      ) : null}
      </div>
    </AccountShell>
  );
}

function ListingForm({
  value,
  images,
  existingImageCount,
  imageInputKey,
  submitLabel,
  disabled,
  onChange,
  onImagesChange,
  onSubmit,
  wizard = false,
}: {
  value: ListingInput;
  images: File[];
  existingImageCount: number;
  imageInputKey?: string | number;
  submitLabel: string;
  disabled: boolean;
  onChange: (value: ListingInput) => void;
  onImagesChange: (images: File[]) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  wizard?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [stepError, setStepError] = useState<string | null>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStepRef = useRef(step);
  useEffect(() => {
    // Do not steal focus on the initial page render. Focus the new heading
    // after every actual step transition, including a return to "Choix".
    if (!wizard || previousStepRef.current === step) return;
    previousStepRef.current = step;
    stepHeadingRef.current?.focus();
  }, [step, wizard]);
  function advance() {
    const problem = validateWizardStep(step, value, images);
    setStepError(problem);
    if (!problem) setStep((current) => Math.min(PUBLICATION_STEPS.length - 1, current + 1));
  }
  function changeOperation(operationType: ListingOperationType) {
    onChange({
      ...value,
      operationType,
      tradeWishes:
        operationType === 'TRADE'
          ? padWishes(value.tradeWishes)
          : [],
    });
  }

  function changeWish(index: number, label: string) {
    onChange({
      ...value,
      tradeWishes: value.tradeWishes.map((wish, wishIndex) =>
        wishIndex === index ? label : wish,
      ),
    });
  }

  function addWish() {
    if (value.tradeWishes.length >= MAX_WISHES) {
      return;
    }

    onChange({
      ...value,
      tradeWishes: [...value.tradeWishes, ''],
    });
  }

  function removeWish(index: number) {
    if (value.tradeWishes.length <= MIN_WISHES) {
      return;
    }

    onChange({
      ...value,
      tradeWishes: value.tradeWishes.filter(
        (_, wishIndex) => wishIndex !== index,
      ),
    });
  }

  return (
    <form className="listing-form" aria-busy={disabled} onSubmit={(event) => {
      if (wizard && step < PUBLICATION_STEPS.length - 1) {
        event.preventDefault();
        advance();
      } else onSubmit(event);
    }}>
      {wizard ? (
        <div className="publication-progress" aria-label="Étapes de publication">
          <p>Étape {step + 1} sur {PUBLICATION_STEPS.length}</p>
          <ol>
            {PUBLICATION_STEPS.map((name, index) => (
              <li key={name} className={index <= step ? 'is-current' : ''} aria-current={index === step ? 'step' : undefined}>
                <span>{index + 1}</span>{name}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {wizard ? (
        <h3 ref={stepHeadingRef} tabIndex={-1} className="publication-step-heading">
          {PUBLICATION_STEPS[step]}
        </h3>
      ) : null}
      {(!wizard || step === 0) ? (
      <fieldset className="choice-group">
        <legend>Je souhaite</legend>
        <label
          className={
            value.operationType === 'TRADE'
              ? 'choice-card is-selected'
              : 'choice-card'
          }
        >
          <input
            type="radio"
            name="operationType"
            value="TRADE"
            checked={value.operationType === 'TRADE'}
            onChange={() => changeOperation('TRADE')}
          />
          <strong>Troquer</strong>
          <span>contre un autre objet</span>
        </label>
        <label
          className={
            value.operationType === 'DONATION'
              ? 'choice-card is-selected'
              : 'choice-card'
          }
        >
          <input
            type="radio"
            name="operationType"
            value="DONATION"
            checked={value.operationType === 'DONATION'}
            onChange={() => changeOperation('DONATION')}
          />
          <strong>Donner</strong>
          <span>sans contrepartie</span>
        </label>
      </fieldset>
      ) : null}

      {(!wizard || step === 1) ? (
      <>
      <label className="field">
        <span>Titre de la fiche</span>
        <input
          required
          minLength={3}
          maxLength={120}
          value={value.title}
          placeholder="Ex. Lot de romans fantastiques"
          onChange={(event) =>
            onChange({ ...value, title: event.target.value })
          }
        />
        <small>{value.title.length}/120</small>
      </label>

      <label className="field">
        <span>Description</span>
        <textarea
          required
          minLength={10}
          maxLength={2000}
          rows={7}
          value={value.description}
          placeholder="État, particularités, dimensions, accessoires inclus…"
          onChange={(event) =>
            onChange({
              ...value,
              description: event.target.value,
            })
          }
        />
        <small>{value.description.length}/2000</small>
      </label>

      <div className="listing-form__enrichment">
        <label className="field">
          <span>Catégorie <small>(facultatif)</small></span>
          <input
            maxLength={80}
            value={value.category ?? ''}
            placeholder="Ex. Livres & BD, Jeux, Figurines"
            onChange={(event) =>
              onChange({ ...value, category: event.target.value })
            }
          />
        </label>

        <label className="field">
          <span>Ville <small>(facultatif)</small></span>
          <input
            maxLength={120}
            autoComplete="address-level2"
            value={value.city ?? ''}
            placeholder="Ex. Argenteuil"
            onChange={(event) =>
              onChange({ ...value, city: event.target.value })
            }
          />
          <small>Indiquez seulement une ville, jamais une adresse précise.</small>
        </label>

        <label className="field">
          <span>État de l’objet <small>(facultatif)</small></span>
          <select
            value={value.condition ?? ''}
            onChange={(event) =>
              onChange({
                ...value,
                condition:
                  (event.target.value || undefined) as
                    | ListingCondition
                    | undefined,
              })
            }
          >
            <option value="">Non précisé</option>
            <option value="NEW">Neuf</option>
            <option value="LIKE_NEW">Comme neuf</option>
            <option value="GOOD">Bon état</option>
            <option value="FAIR">État correct</option>
            <option value="FOR_PARTS">À réparer / pour pièces</option>
          </select>
        </label>
      </div>

      {value.operationType === 'TRADE' ? (
        <fieldset className="wish-editor">
          <legend>Ce qui pourrait vous intéresser</legend>
          <p>
            Indiquez entre 5 et 10 souhaits distincts. Ils seront
            affichés sur la fiche publique.
          </p>
          <div className="wish-editor__list">
            {value.tradeWishes.map((wish, index) => (
              <div className="wish-editor__row" key={index}>
                <label className="field field--compact">
                  <span>Souhait {index + 1}</span>
                  <input
                    required
                    maxLength={120}
                    value={wish}
                    placeholder={
                      index === 0
                        ? 'Ex. Nintendo Switch'
                        : 'Autre objet recherché'
                    }
                    onChange={(event) =>
                      changeWish(index, event.target.value)
                    }
                  />
                </label>
                {value.tradeWishes.length > MIN_WISHES ? (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => removeWish(index)}
                  >
                    Retirer
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {value.tradeWishes.length < MAX_WISHES ? (
            <button
              className="button button--quiet button--small"
              type="button"
              onClick={addWish}
            >
              Ajouter un souhait
            </button>
          ) : null}
        </fieldset>
      ) : null}
      </>
      ) : null}

      {(!wizard || step === 2) ? (
      <fieldset className="image-editor">
        <legend>Galerie de l’objet</legend>
        <p>
          5 à 8 images JPEG, PNG ou WEBP, 5 MiB maximum chacune.
        </p>

        {existingImageCount > 0 && images.length === 0 ? (
          <div className="asset-summary">
            {existingImageCount} image
            {existingImageCount > 1 ? 's' : ''} déjà enregistrée
            {existingImageCount > 1 ? 's' : ''}. Choisissez un
            nouveau lot uniquement pour les remplacer.
          </div>
        ) : null}

        <label className="file-picker">
          <span>Choisir 5 à 8 images</span>
          <input
            key={imageInputKey}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) =>
              onImagesChange(
                Array.from(event.target.files ?? []).slice(
                  0,
                  MAX_IMAGES,
                ),
              )
            }
          />
        </label>

        {images.length > 0 ? (
          <>
            <div className="asset-summary">
              {images.length}/{MAX_IMAGES} image
              {images.length > 1 ? 's' : ''} sélectionnée
              {images.length > 1 ? 's' : ''}
            </div>
            <div className="upload-gallery">
              {images.map((file, index) => (
                <FileImagePreview
                  key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
                  file={file}
                  index={index}
                />
              ))}
            </div>
          </>
        ) : null}
      </fieldset>
      ) : null}

      {wizard && step === 3 ? (
        <div className="publication-review">
          <span className="eyebrow">Avant l’envoi</span>
          <h3>{value.title.trim()}</h3>
          <p>{value.operationType === 'TRADE' ? 'À troquer' : 'À donner'} · {images.length} photos</p>
          <p>{value.description.trim()}</p>
          {(value.category || value.city || value.condition) ? (
            <p>
              {[value.category?.trim(), value.city?.trim(),
                value.condition === 'NEW' ? 'Neuf' :
                value.condition === 'LIKE_NEW' ? 'Comme neuf' :
                value.condition === 'GOOD' ? 'Bon état' :
                value.condition === 'FAIR' ? 'État correct' :
                value.condition === 'FOR_PARTS' ? 'À réparer / pour pièces' :
                null].filter(Boolean).join(' · ')}
            </p>
          ) : null}
          {value.operationType === 'TRADE' ? (
            <p>{value.tradeWishes.map(w => w.trim()).filter(Boolean).length} souhaits pour ce troc</p>
          ) : null}
          <small>Après l’envoi, l’annonce attendra la validation d’un modérateur.</small>
        </div>
      ) : null}
      {wizard && stepError ? <p className="notice notice--error" role="alert">{stepError}</p> : null}
      {wizard ? (
        <div className="publication-actions">
          {step > 0 ? (
            <button type="button" className="button button--quiet" disabled={disabled} onClick={() => { setStepError(null); setStep(v => Math.max(0, v - 1)); }}>Retour</button>
          ) : null}
          {step < PUBLICATION_STEPS.length - 1 ? (
            <button type="submit" className="button" disabled={disabled}>Continuer</button>
          ) : (
            <button type="submit" className="button" disabled={disabled}>{submitLabel}</button>
          )}
        </div>
      ) : (
        <button className="button button--full" type="submit" disabled={disabled}>{submitLabel}</button>
      )}
    </form>
  );
}

function FileImagePreview({
  file,
  index,
}: {
  file: File;
  index: number;
}) {
  const imageRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const image = imageRef.current;

    if (image) {
      image.src = url;
    }

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <figure>
      <img
        ref={imageRef}
        alt={`Aperçu ${index + 1} : ${file.name}`}
      />
      <figcaption>{index + 1}</figcaption>
    </figure>
  );
}

function PageLoading({
  label,
  compact = false,
}: {
  label: string;
  compact?: boolean;
}) {
  return (
    <div className={compact ? 'page-loading is-compact' : 'page-loading'}>
      <span className="page-loading__mark" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
