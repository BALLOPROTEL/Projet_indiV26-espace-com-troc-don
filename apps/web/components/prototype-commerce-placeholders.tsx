import Link from 'next/link';
import { RoadmapBadge } from './design-system';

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
          <span>✦</span>
          <strong>PRODUIT</strong>
        </div>

        <section className="pm-product-placeholder__info">
          <span className="pm-overline">CATALOGUE RÉEL CONNECTÉ</span>
          <h1>Choisissez un produit publié</h1>
          <RoadmapBadge>LOT L4A</RoadmapBadge>
          <p>
            Les fiches produit utilisent désormais les vrais prix, variantes
            stocks et images du service Catalog. Cette route neutre ne fabrique aucun
            produit lorsqu’aucun identifiant réel n’a été sélectionné.
          </p>

          <div className="pm-product-placeholder__actions">
            <Link className="pm-button pm-button--orange" href="/boutique">
              Voir les produits publiés
            </Link>
          </div>

          <ul className="pm-product-placeholder__specs">
            <li><strong>Catalogue :</strong> backend Produit connecté</li>
            <li><strong>Images :</strong> médias réels Catalog / MinIO</li>
            <li><strong>Panier :</strong> connecté au Commerce Service</li>
            <li><strong>Commande :</strong> brouillon réel connecté en L5B</li>
            <li><strong>Paiement :</strong> volontairement reporté au lot suivant</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
