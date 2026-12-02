import { socialLinks } from '../src/lib/socials.js'

export const site = {
  url: 'https://barakuda.ng/',
  title: 'Barakuda Pub Abuja | Menu, Food & Reservations',
  description: 'Explore Nigerian favourites, soups, grills and more at Barakuda Pub, National Stadium Abuja, behind the Lawn Tennis Court. View our menu and place your order.',
  image: 'https://barakuda.ng/social-preview.png',
  imageAlt: 'Barakuda Pub — Nigerian favourites, good food and great company in Abuja',
}
export const restaurant = {
  '@context': 'https://schema.org', '@type': 'Restaurant', '@id': site.url + '#restaurant',
  name: 'Barakuda Pub', url: site.url, description: site.description,
  image: site.image, logo: site.url + 'logo.png', telephone: '+2348034424069',
  address: { '@type': 'PostalAddress', streetAddress: 'National Stadium, behind Lawn Tennis Court', addressLocality: 'Abuja', addressRegion: 'Federal Capital Territory', addressCountry: 'NG' },
  servesCuisine: ['Nigerian'], hasMenu: site.url + '#menu',
  sameAs: socialLinks.map(social => social.href),
}
export function privateDocument(html) {
  return html.replace(/<title>.*?<\/title>/s, '<title>Staff & Order Tracking | Barakuda Pub</title>')
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, nofollow, noarchive" />')
    .replace(/\s*<meta (?:property="og:[^"]+"|name="twitter:[^"]+")[^>]*>/g, '')
    .replace(/\s*<link rel="canonical"[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
    .replace(/<div id="root">[\s\S]*?<\/div>/, '<div id="root"><p>Enable JavaScript to access staff tools or track your order.</p></div>')
}
