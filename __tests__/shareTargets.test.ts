// domain/shareTargets.ts: the links behind Already Dinner's own share menu.

import { canTextFrom, isWebLink, opensWebPage, shareTargets } from '../src/domain/shareTargets';

const link = {
  title: 'Banana chips',
  text: 'Banana chips, a recipe on Already Dinner: https://x.example/r/banana-chips',
  url: 'https://x.example/r/banana-chips',
  lead: 'Banana chips, a recipe on Already Dinner',
};

const ids = (list: { id: string }[]) => list.map((x) => x.id);
const href = (list: { id: string; href: string }[], id: string) => list.find((x) => x.id === id)!.href;

describe('share targets', () => {
  it('offers messages, WhatsApp, email and every social site for a link', () => {
    expect(ids(shareTargets(link))).toEqual(['messages', 'whatsapp', 'email', 'facebook', 'pinterest', 'x']);
  });

  it('only offers social sites for a link', () => {
    expect(ids(shareTargets({ title: 'Soup', text: 'Soup\n\nIngredients\n• water' }))).toEqual(['messages', 'whatsapp', 'email']);
    // A link that isn't a web page doesn't go to social sites either.
    expect(ids(shareTargets({ ...link, url: 'javascript:alert(1)' }))).toEqual(['messages', 'whatsapp', 'email']);
  });

  it('can limit the social sites and leave out texting', () => {
    expect(ids(shareTargets(link, { social: ['facebook', 'x'], texting: false }))).toEqual(['whatsapp', 'email', 'facebook', 'x']);
  });

  it('builds a text message both iOS and Android read', () => {
    expect(href(shareTargets(link), 'messages')).toBe(`sms:?&body=${encodeURIComponent(link.text)}`);
  });

  it('puts the whole message in WhatsApp', () => {
    const url = new URL(href(shareTargets(link), 'whatsapp'));
    expect(url.origin).toBe('https://wa.me');
    expect(url.searchParams.get('text')).toBe(link.text);
  });

  it('writes the email with a subject and CRLF line breaks, all encoded', () => {
    const mail = href(shareTargets({ title: 'Mac & cheese', text: 'Mac & cheese\nStep 1?' }), 'email');
    expect(mail).toBe('mailto:?subject=Mac%20%26%20cheese&body=Mac%20%26%20cheese%0D%0AStep%201%3F');
  });

  it('sends the link (and a short lead on X) to social sites', () => {
    const list = shareTargets(link);
    expect(new URL(href(list, 'facebook')).searchParams.get('u')).toBe(link.url);
    const pin = new URL(href(list, 'pinterest'));
    expect(pin.searchParams.get('url')).toBe(link.url);
    expect(pin.searchParams.get('description')).toBe('Banana chips');
    const x = new URL(href(list, 'x'));
    expect(x.origin).toBe('https://x.com');
    expect(x.searchParams.get('url')).toBe(link.url);
    expect(x.searchParams.get('text')).toBe(link.lead);
    // Without a lead, X gets the title.
    expect(new URL(href(shareTargets({ ...link, lead: undefined }), 'x')).searchParams.get('text')).toBe('Banana chips');
  });

  it('knows where a text message link works', () => {
    expect(canTextFrom('ios')).toBe(true);
    expect(canTextFrom('android')).toBe(true);
    expect(canTextFrom('web', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15')).toBe(true);
    expect(canTextFrom('web', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')).toBe(true);
    expect(canTextFrom('web', 'Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe(true);
    expect(canTextFrom('web', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0')).toBe(false);
    expect(canTextFrom('web', 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0')).toBe(false);
    expect(canTextFrom('windows')).toBe(false);
  });

  it('tells web pages from app links', () => {
    expect(opensWebPage('https://wa.me/?text=hi')).toBe(true);
    expect(opensWebPage('mailto:?subject=hi')).toBe(false);
    expect(opensWebPage('sms:?&body=hi')).toBe(false);
    expect(isWebLink('https://x.example/r/a')).toBe(true);
    expect(isWebLink('ftp://x.example')).toBe(false);
    expect(isWebLink(undefined)).toBe(false);
  });
});
