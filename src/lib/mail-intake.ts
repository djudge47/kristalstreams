export const SUPPORT_ADDRESS = 'support@kristalstream.com';
export const NEWSLETTER_REQUEST_PATH = '/client/support/new?request=newsletter';
export const NEWSLETTER_SUBJECT = 'Newsletter request';
export const NEWSLETTER_DESCRIPTION = 'I would like to receive Kristal Streams news and announcements at my verified website email address. Please confirm whether updates are available. I understand this is a request, not an activated subscription.';
export const CONTACT_EMAIL_LINK = 'mailto:' + SUPPORT_ADDRESS + '?subject=' + encodeURIComponent('Kristal Streams support');
export const NEWSLETTER_EMAIL_LINK = 'mailto:' + SUPPORT_ADDRESS + '?subject=' + encodeURIComponent(NEWSLETTER_SUBJECT) + '&body=' + encodeURIComponent('I would like to receive Kristal Streams news and announcements at this email address. Please confirm whether updates are available.');
export function isNewsletterRequest(search: string): boolean {
  return new URLSearchParams(search).get('request') === 'newsletter';
}
