'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useAuth } from './auth-provider';
import { BrandMark } from './design-system';
import { SiteIcon } from './site-icon';

const desktopLinks = [
  { href: '/', label: 'Accueil' },
  { href: '/boutique', label: 'Boutique' },
  { href: '/echanges', label: 'Échanges & dons' },
  { href: '/fanzines', label: 'Fanzines' },
  { href: '/festival', label: 'Festival' },
] as const;

const mobileLinks = [
  { href: '/', label: 'Accueil', icon: 'home' },
  { href: '/boutique', label: 'Boutique', icon: 'store' },
  { href: '/echanges', label: 'Échanges', icon: 'exchange' },
  { href: '/publier', label: 'Publier', icon: 'plus' },
  { href: '/espace', label: 'Compte', icon: 'account' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const accountMenuRef = useRef<HTMLDetailsElement>(null);
  const { ready, authenticated, username, roles, login, logout } = useAuth();
  const elevatedRole = roles.includes('ADMIN')
    ? 'Administrateur'
    : roles.includes('MODERATOR')
      ? 'Modérateur'
      : null;

  const closeAccountMenu = () => {
    if (accountMenuRef.current) accountMenuRef.current.open = false;
  };

  useEffect(() => {
    closeAccountMenu();
  }, [pathname]);

  return (
    <>
      <div className="pm-topbar">
        La maison de tous les passionnés : collectionner, donner et échanger
      </div>

      <header className="pm-header">
        <div className="pm-wrap pm-header__inner">
          <Link className="pm-brand" href="/" aria-label="La Petite Maison de l’Épouvante, accueil">
            <BrandMark />
            <span className="pm-brand__copy">
              <strong>La Petite Maison<br />de l’Épouvante</strong>
              <small>BOUTIQUE &amp; COMMUNAUTÉ</small>
            </span>
          </Link>

          <nav className="pm-main-nav" aria-label="Navigation principale">
            {desktopLinks.map((link) => {
              const active =
                (link.href === '/' && pathname === '/') ||
                (link.href !== '/' && pathname.startsWith(link.href));
              return (
                <Link
                  key={link.href}
                  className={active ? 'pm-navlink is-active' : 'pm-navlink'}
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="pm-header__actions">
            <Link
              className="pm-icon-button"
              href="/panier"
              aria-label="Mon panier"
              title="Mon panier"
            >
              <SiteIcon name="cart" />
            </Link>
            <Link
              className="pm-icon-button"
              href="/mes-commandes"
              aria-label="Mes commandes"
              title="Mes commandes"
            >
              <SiteIcon name="orders" />
            </Link>
            <Link
              className="pm-icon-button"
              href="/favoris"
              aria-label="Mes favoris"
              title="Mes favoris"
            >
              <SiteIcon name="heart" />
            </Link>
            <Link
              className="pm-icon-button"
              href="/messages"
              aria-label="Mes échanges"
              title="Mes échanges"
            >
              <SiteIcon name="message" />
            </Link>
            <Link
              className="pm-icon-button"
              href="/notifications"
              aria-label="Mes notifications"
              title="Mes notifications"
            >
              <SiteIcon name="bell" />
            </Link>

            {ready && authenticated ? (
              <details className="pm-account-menu" ref={accountMenuRef}>
                <summary aria-label="Ouvrir les accès du compte">
                  <SiteIcon name="account" />
                  <span>Mon espace</span>
                  <SiteIcon name="chevron" />
                </summary>
                <div className="pm-account-menu__panel">
                  <div className="pm-account-menu__identity">
                    <strong>{username?.trim() || 'Mon compte'}</strong>
                    {elevatedRole ? (
                      <span><SiteIcon name="shield" /> {elevatedRole}</span>
                    ) : (
                      <span>Membre</span>
                    )}
                  </div>
                  <Link href="/espace" onClick={closeAccountMenu}>Tableau de bord</Link>
                  <Link href="/publier" onClick={closeAccountMenu}>Déposer un objet</Link>
                  <Link href="/mes-annonces" onClick={closeAccountMenu}>Mes annonces</Link>
                  <Link href="/panier" onClick={closeAccountMenu}>Mon panier</Link>
                  <Link href="/commande" onClick={closeAccountMenu}>Passer commande</Link>
                  <Link href="/mes-commandes" onClick={closeAccountMenu}>Mes commandes</Link>
                  <Link href="/messages" onClick={closeAccountMenu}>Mes échanges</Link>
                  {elevatedRole ? (
                    <Link href="/moderation" onClick={closeAccountMenu}>Modération</Link>
                  ) : null}
                  {roles.includes('ADMIN') ? (
                    <Link href="/admin" onClick={closeAccountMenu}>Administration</Link>
                  ) : null}
                  <button
                    type="button"
                    data-account-action="logout"
                    onClick={() => void logout()}
                  >
                    <SiteIcon name="sign-out" />
                    Se déconnecter
                  </button>
                </div>
              </details>
            ) : (
              <button
                className="pm-button pm-button--navy pm-header__login"
                type="button"
                disabled={!ready}
                onClick={() => void login()}
              >
                {ready ? 'Se connecter' : 'Connexion…'}
              </button>
            )}
          </div>
        </div>
      </header>

      <nav className="pm-mobilebar" aria-label="Navigation mobile">
        {mobileLinks.map((link) => (
          <Link key={link.href} href={link.href}>
            <span aria-hidden="true"><SiteIcon name={link.icon} /></span>
            {link.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
