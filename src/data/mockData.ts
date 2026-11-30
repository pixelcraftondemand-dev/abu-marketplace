import type { LocationNode } from '../types';

export const SIERRA_LEONE_LOCATIONS: LocationNode[] = [
  {
    id: 'freetown-central',
    name: 'Freetown (Central / CBD)',
    province: 'Western Area',
    transitTime: 'Same-Day (2–4 hrs)',
    deliveryFeeSLE: 15,
    hubName: 'Siaka Stevens Hub',
  },
  {
    id: 'freetown-west',
    name: 'Aberdeen & Lumley',
    province: 'Western Area',
    transitTime: 'Same-Day (3–5 hrs)',
    deliveryFeeSLE: 20,
    hubName: 'Lumley Beach Express Center',
  },
  {
    id: 'freetown-east',
    name: 'Kissy & Wellington',
    province: 'Western Area',
    transitTime: 'Same-Day (4–6 hrs)',
    deliveryFeeSLE: 20,
    hubName: 'Kissy Industrial Depot',
  },
  {
    id: 'waterloo',
    name: 'Waterloo & Hastings',
    province: 'Western Area',
    transitTime: 'Next-Day (24 hrs)',
    deliveryFeeSLE: 30,
    hubName: 'Waterloo Crossroads Depot',
  },
  {
    id: 'bo-city',
    name: 'Bo City',
    province: 'Southern Province',
    transitTime: '24–48 hrs',
    deliveryFeeSLE: 40,
    hubName: 'Bo Provincial Logistics Hub',
  },
  {
    id: 'makeni',
    name: 'Makeni',
    province: 'Northern Province',
    transitTime: '24–48 hrs',
    deliveryFeeSLE: 40,
    hubName: 'Makeni Clocktower Distribution Hub',
  },
  {
    id: 'kenema',
    name: 'Kenema',
    province: 'Eastern Province',
    transitTime: '48–72 hrs',
    deliveryFeeSLE: 50,
    hubName: 'Kenema Hangha Express Hub',
  },
  {
    id: 'kono',
    name: 'Koidu / Kono',
    province: 'Eastern Province',
    transitTime: '48–72 hrs',
    deliveryFeeSLE: 55,
    hubName: 'Koidu City Central Terminal',
  },
];


/**
 * Detects Sierra Leone Mobile Money carrier from phone input
 */
export function detectCarrier(rawPhone: string): {
  carrier: 'orange' | 'afrimoney' | null;
  name: string;
  badgeColor: string;
  ussdCode: string;
} {
  const cleaned = rawPhone.replace(/\D/g, '');
  // Sierra Leone local format starts with 07, 08, 09, 03 or international 2327, 2328, 2329, 2323
  let localPrefix = '';
  if (cleaned.startsWith('232')) {
    localPrefix = '0' + cleaned.substring(3, 5);
  } else if (cleaned.length >= 3) {
    localPrefix = cleaned.substring(0, 3);
  } else if (cleaned.length >= 2) {
    localPrefix = cleaned.substring(0, 2);
  }

  // Orange prefixes: 072, 073, 074, 075, 076, 078, 079, 07
  if (localPrefix.startsWith('07') && !localPrefix.startsWith('077')) {
    return {
      carrier: 'orange',
      name: 'Orange Money',
      badgeColor: '#FF6600',
      ussdCode: '*144#',
    };
  }

  // Afrimoney (Africell) prefixes: 088, 080, 030, 033, 099, 077, 08, 03, 09
  if (
    localPrefix.startsWith('08') ||
    localPrefix.startsWith('03') ||
    localPrefix.startsWith('09') ||
    localPrefix.startsWith('077')
  ) {
    return {
      carrier: 'afrimoney',
      name: 'Afrimoney (Africell)',
      badgeColor: '#7A1CAC',
      ussdCode: '*161#',
    };
  }

  return {
    carrier: null,
    name: 'Select Provider',
    badgeColor: '#5A6872',
    ussdCode: '',
  };
}

export function formatSLE(amount: number): { prefix: string; value: string } {
  return {
    prefix: 'SLE',
    value: new Intl.NumberFormat('en-US').format(amount),
  };
}
