import Link from 'next/link';
import { SiteIcon } from './site-icon';

function Breadcrumb({
  items,
}: {
  items: Array<{ label: string; href?: string }>;
}) {
  return (
    <nav className="pm-breadcrumbs" aria-label="Fil d’Ariane">
      <Link href="/">Accueil</Link>
      {items.map((item) => (
        <span key={item.label} className="pm-breadcrumbs__pair">
          <span aria-hidden="true">›</span>
          {item.href ? <Link href={item.href}>{item.label}</Link> : <strong>{item.label}</strong>}
        </span>
      ))}
    </nav>
  );
}

export function ProductPlaceholderPage() {
  return (
    <div className="pm-prototype-page">
      <Breadcrumb
        items={[
          { label: 'Boutique', href: '/boutique' },
          { label: 'Fiche produit' },
        ]}
      />

      <div className="pm-product-placeholder">
        <div className="pm-product-placeholder__visual" aria-hidden="true">
          <span><SiteIcon name="image" /></span>
          <strong>PRODUIT</strong>
        </div>

        <section className="pm-product-placeholder__info">
          <span className="pm-overline">Boutique</span>
          <h1>Choisissez un produit publié</h1>
          <p>
            Sélectionnez un article de la boutique pour consulter ses photos, son prix et ses options.
          </p>

          <div className="pm-product-placeholder__actions">
            <Link className="pm-button pm-button--orange" href="/boutique">
              Voir les produits publiés
            </Link>
          </div>

        </section>
      </div>
    </div>
  );
}
