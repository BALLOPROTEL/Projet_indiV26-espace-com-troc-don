// Predicates evaluated inside the current Chrome document. A public page
// may render before the asynchronous identity check completes.
export function accountMenuReady(origin) {
  return 'location.origin===' + JSON.stringify(origin) +
    '&&!!document.querySelector(".pm-account-menu summary")' +
    '&&!!document.querySelector(".pm-account-menu [data-account-action=logout]")';
}

export function anonymousHeaderReady(origin) {
  return 'location.origin===' + JSON.stringify(origin) +
    '&&document.querySelector(".pm-header__login")?.textContent.trim()==="Se connecter"' +
    '&&!document.querySelector(".pm-header__login")?.disabled' +
    '&&!document.querySelector(".pm-account-menu")';
}
