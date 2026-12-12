// Keycloak owns token validity and clears rejected sessions. A network
// failure may leave a refreshable session; never clear it merely on rejection.
export function refreshExpiredSession(
  adapter: { updateToken: (minValidity: number) => Promise<boolean> },
  syncIdentity: () => void,
): Promise<void> {
  return adapter.updateToken(30).then(syncIdentity, syncIdentity);
}
