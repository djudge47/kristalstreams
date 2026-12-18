// Legacy login verification only; never used for creating or changing streaming logins.
export const legacyStreamingUsername = value => typeof value === 'string' && /^[A-Za-z0-9_.-]{3,64}$/.test(value);
export const legacyStreamingPassword = value => typeof value === 'string' && value.length >= 1 && value.length <= 128 && !/[\p{C}]/u.test(value);
export function existingLinkInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).sort().join(',') !== 'ownerConfirmed,password,username' ||
      input.ownerConfirmed !== true || !legacyStreamingUsername(input.username) ||
      !legacyStreamingPassword(input.password)) return null;
  return {username: input.username, password: input.password};
}
