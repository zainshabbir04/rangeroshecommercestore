import { CONTACT, RETURN_POLICY } from './store';

export type PolicySlug =
  | 'privacy-policy'
  | 'terms'
  | 'exchange-policy'
  | 'shipping-policy'
  | 'refund-policy';

export interface PolicyDocument {
  slug: PolicySlug;
  path: `/${PolicySlug}`;
  title: string;
  metaDescription: string;
  category: string;
  summary: string;
  points: string[];
}

/**
 * Policy documents rendered on dedicated storefront pages (/privacy-policy, /terms,
 * /exchange-policy, /shipping-policy, /refund-policy) and via edge SSR.
 *
 * NOTE: Existing store policy text is preserved and return/exchange/refund wording
 * strictly matches the confirmed business policy. Missing standard legal terms are
 * explicitly flagged with TODO comments below for the store owner to fill in rather
 * than inventing legal clauses.
 */
export const POLICY_DOCUMENTS: Record<PolicySlug, PolicyDocument> = {
  'privacy-policy': {
    slug: 'privacy-policy',
    path: '/privacy-policy',
    title: 'Privacy Policy',
    metaDescription:
      'Read the Rang e Rosh Privacy Policy detailing how your name, phone, email, and delivery address are protected and used for order processing.',
    category: 'Company Policies',
    summary:
      'How Rang e Rosh collects, uses, and safeguards your contact and delivery information.',
    // TODO(owner): Add cookies & analytics disclosure (Meta Pixel, TikTok Pixel),
    // data retention period, data deletion contact procedure, and registered business address.
    points: [
      'Rang e Rosh respects your privacy and protects your personal contact and delivery details (Name, Phone/WhatsApp Number, Email, and Shipping Address).',
      'Your information is used strictly for processing your 2-piece stitched suit orders, dispatch tracking, and direct WhatsApp order confirmation.',
      'We never sell, rent, or share customer information with unauthorized third-party marketers.',
      `For privacy questions or to request updates to your order contact details, reach us at ${CONTACT.email} or call/WhatsApp ${CONTACT.callDisplay}.`,
    ],
  },
  terms: {
    slug: 'terms',
    path: '/terms',
    title: 'Terms & Conditions',
    metaDescription:
      'Review the Rang e Rosh Terms & Conditions covering stitched suit specifications, pricing in PKR, Cash on Delivery confirmation, and order fulfillment.',
    category: 'Company Policies',
    summary:
      'Terms governing purchases, pricing, Cash on Delivery verification, and product presentation at Rang e Rosh.',
    // TODO(owner): Add governing law / jurisdiction (e.g., Pakistan), intellectual property
    // ownership statement, and limitation of liability clause.
    points: [
      'All ensembles displayed on Rang e Rosh are authentic 2-piece stitched suits crafted with high-density embroidery and Premium Cambric Fabric.',
      'Orders placed via Cash on Delivery (COD) are confirmed directly via WhatsApp prior to courier dispatch.',
      'Prices are listed in Pakistani Rupees (Rs) and are inclusive of applicable taxes.',
      'Product colors are photographed under studio lighting; slight variations may occur due to screen calibration.',
      'Stock availability is validated in real time. Confirmed orders reserve your ensemble immediately.',
      'Rang e Rosh reserves the right to cancel unconfirmed orders if customer phone/address details are incomplete.',
    ],
  },
  'exchange-policy': {
    slug: 'exchange-policy',
    path: '/exchange-policy',
    title: 'Exchange Policy',
    metaDescription:
      'Rang e Rosh 7-day exchange policy for size issues or defects. Customer pays return shipping for size exchanges. Contact 0313 0888048.',
    category: 'Company Policies',
    summary: RETURN_POLICY.summary,
    // TODO(owner): Add the physical return/exchange parcel address and expected
    // exchange dispatch turnaround time once the returned suit is received.
    points: [
      'We offer a 7-day exchange policy from the date of delivery for size issues or manufacturing defects.',
      'For size exchanges, the customer pays the return shipping charges.',
      'Items must be unused, unwashed, and in original packaging with all tags intact.',
      `Contact our official WhatsApp team (${CONTACT.whatsappDisplay}) with your Order ID within 7 days of delivery to initiate a size or defect exchange.`,
    ],
  },
  'shipping-policy': {
    slug: 'shipping-policy',
    path: '/shipping-policy',
    title: 'Shipping Policy',
    metaDescription:
      'Nationwide delivery across Pakistan within 3–4 working days after WhatsApp order confirmation. Standard shipping Rs 250; free above Rs 10,000.',
    category: 'Company Policies',
    summary:
      'Nationwide Cash on Delivery dispatch, delivery timelines, and shipping charges across Pakistan.',
    // TODO(owner): Add courier partner names, remote-area delivery timelines,
    // and handling terms for undelivered or refused COD parcels.
    points: [
      'Nationwide delivery across Pakistan within 3–4 working days after WhatsApp order confirmation.',
      'Standard nationwide shipping is Rs 250, with Complimentary Free Shipping on orders above Rs 10,000.',
      'Every parcel is packed in sealed protective boutique packaging and shipped via trusted nationwide couriers.',
      `For dispatch or tracking updates, call or WhatsApp our team on ${CONTACT.whatsappDisplay}.`,
    ],
  },
  'refund-policy': {
    slug: 'refund-policy',
    path: '/refund-policy',
    title: 'Return & Refund Policy',
    metaDescription:
      'Rang e Rosh Return & Refund Policy: 7-day exchange for size issues or defects; refund only for damaged, defective, or wrong items.',
    category: 'Company Policies',
    summary: RETURN_POLICY.summary,
    // TODO(owner): Add required inspection proof (e.g., photos of damage/defect),
    // physical return address, and who covers return shipping for damaged/wrong items.
    points: [
      'Refunds are offered only for damaged, defective, or wrong items received.',
      'Size issues are eligible for a 7-day exchange (not a cash refund), and the customer pays return shipping for size exchanges.',
      'Items returned for a defect, damage, or wrong-item claim must be reported within 7 days of delivery and kept unused in original packaging.',
      'Once an eligible return parcel is received and inspected, refunds are processed within 3–5 working days via Bank Transfer, JazzCash, or EasyPaisa.',
      `To report a damaged, defective, or wrong item, message our official WhatsApp (${CONTACT.whatsappDisplay}) with your Order ID.`,
    ],
  },
};

export const POLICY_LIST: PolicyDocument[] = [
  POLICY_DOCUMENTS['privacy-policy'],
  POLICY_DOCUMENTS.terms,
  POLICY_DOCUMENTS['exchange-policy'],
  POLICY_DOCUMENTS['shipping-policy'],
  POLICY_DOCUMENTS['refund-policy'],
];
