/**
 * Public contact details for ABU Marketplace.
 *
 * The support desk number and the Freetown studio address appear in the footer,
 * tracking receipts, the WhatsApp hand-off, legal terms and the Organization
 * structured data. Keeping them here means a change lands everywhere at once
 * instead of leaving one page pointing at a closed desk.
 */
export const SITE_CONTACT = {
  /** Local Sierra Leone format, e.g. for forms that ask for 0XX XXXXXX. */
  phoneLocal: '071110054',
  /** Human-friendly international format. */
  phoneDisplay: '+232 71 110 054',
  /** Dialable format for tel: links. */
  phoneE164: '+23271110054',
  /** Digits only, country code first, for wa.me links. */
  whatsappNumber: '23271110054',
  street: '30 Pratt Street',
  area: 'New England Ville',
  city: 'Freetown',
  country: 'Sierra Leone',
  addressLine: '30 Pratt Street, New England Ville, Freetown',
  addressFull: '30 Pratt Street, New England Ville, Freetown, Sierra Leone',
  hours: 'Mon–Sat: 8:00 AM – 7:00 PM GMT',
  directionsUrl:
    'https://www.google.com/maps/search/?api=1&query=30+Pratt+Street%2C+New+England+Ville%2C+Freetown%2C+Sierra+Leone',
} as const;
