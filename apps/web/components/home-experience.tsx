'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { listingsApi } from '../lib/api';
import type { Listing } from '../lib/types';
import { ListingCard } from './listing-card';
import { SectionHeading } from './design-system';
import { SiteIcon } from './site-icon';

const shopUniverses = [
  ['package', 'Figurines'],
  ['film', 'Films & Blu-ray'],
  ['book', 'BD & Livres'],
  ['game', 'Jeux'],
  ['gift', 'Goodies'],
] as const;

export function HomeExperience() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;

    void listingsApi.public()
      .then((data) => {
        if (!active) return;
        setListings(data);
        setError(null);
      })
      .catch((reason: unknown) => {
        if (!active) return;
        setListings([]);
        setError(
          reason instanceof Error
            ? reason.message
            : 'Impossible de charger les annonces.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reload]);

  const communityPreview = useMemo(
    () => listings.filter((listing) => listing.status === 'APPROVED').slice(0, 3),
    [listings],
  );

  return (
    <div className="pm-home home-v2">
      <section className="pm-hero home-v2__welcome" aria-labelledby="pm-home-title">
        <div className="pm-hero__copy">
          <span className="pm-eyebrow">Boutique &amp; communauté</span>
          <h1 id="pm-home-title">
            Des frissons à acheter.<br />
            <em>Des passions à partager.</em>
          </h1>
          <p>
            Collectionnez, échangez et partagez votre passion du fantastique.
          </p>
          <div className="pm-hero__actions home-v2__hero-actions">
            <Link className="pm-button pm-button--orange" href="/boutique">
              Explorer la boutique →
            </Link>
            <Link className="pm-button pm-button--light" href="/echanges">
              Découvrir les échanges ↔
            </Link>
          </div>
        </div>

        <div className="pm-hero__graphic" aria-hidden="true">
          <div className="pm-moon" />
          
          <div className="pm-house">
            <div className="pm-house__roof" />
            <div className="pm-house__main" />
            <div className="pm-house__window pm-house__window--one" />
            <div className="pm-house__window pm-house__window--two" />
            <div className="pm-house__door" />
          </div>
        </div>
      </section>

      <section className="pm-promises" aria-label="Promesses de la plateforme">
        <article><span><SiteIcon name="package" /></span><div><strong>Univers boutique</strong><small>Produits et collections</small></div></article>
        <article><span><SiteIcon name="shield" /></span><div><strong>Parcours sécurisé</strong><small>Votre compte protégé</small></div></article>
        <article><span><SiteIcon name="exchange" /></span><div><strong>Seconde vie</strong><small>Dons et trocs entre membres</small></div></article>
        <article><span><SiteIcon name="message" /></span><div><strong>Une vraie communauté</strong><small>Échanges avec les passionnés</small></div></article>
      </section>

      <section className="pm-section pm-home-shop-teaser">
        <SectionHeading
          title="Explorer la boutique"
          description="Livres, films, jeux et objets de collection."
        />
        <div className="pm-home-universe-strip">
          {shopUniverses.map(([icon, label]) => (
            <Link href="/boutique" key={label}>
              <span aria-hidden="true"><SiteIcon name={icon} /></span>
              <strong>{label}</strong>
            </Link>
          ))}
        </div>
      </section>

      <section className="pm-section pm-community-feature">
        <div>
          <span className="pm-overline">Le coin des passionnés</span>
          <h2>Un objet chez vous.<br />Une belle histoire ailleurs.</h2>
          <p>
            Proposez un livre, un jeu, une figurine ou un objet en don ou en troc.
            Retrouvez les annonces des autres membres.
          </p>
          <div className="pm-community-feature__actions">
            <Link className="pm-button pm-button--teal" href="/echanges">
              Voir les annonces ↔
            </Link>
            <Link className="pm-button pm-button--outline" href="/publier">
              Déposer une annonce
            </Link>
          </div>
        </div>
        <div className="pm-swap-illustration" aria-hidden="true">
          <span><SiteIcon name="book" /></span><strong><SiteIcon name="exchange" /></strong><span><SiteIcon name="game" /></span>
        </div>
      </section>

      <section className="pm-section" aria-labelledby="pm-community-title">
        <SectionHeading
          eyebrow="Communauté"
          title="Tout juste dans la communauté"
          titleId="pm-community-title"
          description="Les dernières annonces de don et de troc."
          action={<Link className="pm-text-link" href="/echanges">Tout voir →</Link>}
        />

        {loading ? (
          <div className="pm-listing-grid home-v2__grid" aria-busy="true">
            {Array.from({ length: 3 }, (_, index) => (
              <div className="pm-skeleton" key={index} aria-hidden="true" />
            ))}
          </div>
        ) : null}

        {!loading && error ? (
          <div className="pm-error home-v2__error" role="alert">
            <strong>Impossible de charger l’aperçu communautaire.</strong>
            <p>{error}</p>
            <button
              className="pm-button pm-button--navy"
              type="button"
              onClick={() => {
                setLoading(true);
                setError(null);
                setReload((count) => count + 1);
              }}
            >
              Réessayer
            </button>
          </div>
        ) : null}

        {!loading && !error && communityPreview.length === 0 ? (
          <div className="pm-prototype-empty">
            <h2>Les premières annonces arriveront bientôt.</h2>
            <p>Les annonces approuvées par la modération apparaîtront ici.</p>
          </div>
        ) : null}

        {!loading && !error && communityPreview.length > 0 ? (
          <div className="pm-listing-grid home-v2__grid">
            {communityPreview.map((listing) => (
              <ListingCard
                key={listing.id}
                listing={listing}
                href={'/annonces/' + listing.id}
                showAvailability
              />
            ))}
          </div>
        ) : null}
      </section>

      <section className="pm-section pm-story-grid">
        <article>
          <div className="pm-story-art" aria-hidden="true">
            <strong>ÉPOUVANTE</strong><span><SiteIcon name="moon" /></span>
          </div>
          <div>
            <span className="pm-overline">Le fanzine</span>
            <h2>Des histoires à dévorer.</h2>
            <p>Découvrez les publications de la maison.</p>
            <Link className="pm-text-link" href="/fanzines">Découvrir →</Link>
          </div>
        </article>
        <article>
          <div className="pm-story-art pm-story-art--festival" aria-hidden="true">
            <strong>FESTIVAL</strong><span><SiteIcon name="film" /></span>
          </div>
          <div>
            <span className="pm-overline">Événements</span>
            <h2>Le Petit Festival</h2>
            <p>Retrouvez les actualités et les rencontres.</p>
            <Link className="pm-text-link" href="/festival">Voir l’actualité →</Link>
          </div>
        </article>
      </section>
    </div>
  );
}
