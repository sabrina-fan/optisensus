function postAuth(path: string, body: Record<string, string>) {
  return fetch('/api/auth/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    credentials: 'same-origin',
  })
}

export function signIn(email: string, password: string) {
  return postAuth('sign-in/email', { email, password })
}

export function forgotPassword(email: string) {
  return postAuth('forgot-password', { email })
}

export function resetPassword(token: string, newPassword: string) {
  return postAuth('reset-password', { token, newPassword })
}

export function changePassword(currentPassword: string, newPassword: string) {
  return postAuth('change-password', { currentPassword, newPassword })
}

export function signOut() {
  return fetch('/api/auth/sign-out', {
    method: 'POST',
    headers: { Accept: 'application/json' },
    credentials: 'same-origin',
    signal: AbortSignal.timeout(10000),
  })
}
