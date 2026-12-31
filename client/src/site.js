// Your business details. Change them here and the whole website updates.
import { BRAND, FACEBOOK } from './pageInfo.js';

export const site = {
  name: BRAND,
  logo: '/images/logo.webp',
  // Shown in the footer and on the Contact page.
  address: ['Mymensingh Sadar,', 'Bangladesh'],
  phone: '+880 1886-327284',
  email: 'info@ieltscaptain.com',
  // Digits only, with 880. The green chat button opens this number. Empty hides the button.
  whatsapp: '8801886327284',
  // Paste full https:// links. Until then the icon is shown without a link.
  social: { facebook: FACEBOOK, youtube: '', instagram: '' },
  // The CRM behind the contact and webinar forms. "npm run dev" uses the CRM on this computer.
  crmUrl: import.meta.env.DEV ? 'http://localhost:3000' : 'https://crm.ieltscaptain.com',
  // The number of your Meta Pixel, from Facebook Events Manager. Use the same one in the CRM. Empty turns it off.
  metaPixelId: '',
  // Paste your Trustpilot page link to show the badge on reviews.
  trustpilotUrl: '',
};

// Only facts you can prove. Student numbers and success rates belong here once you have counted them.
export const stats = [
  ['100%', 'Live Online Classes'],
  ['4', 'IELTS Skills Taught'],
  ['25', 'Students per Batch'],
  ['3', 'Classes Every Week'],
  ['Free', 'IELTS Webinars'],
];

// Real student reviews, with the student's permission. The section stays hidden while this list is empty.
// { title: '', text: '', name: '', role: 'IELTS Band 7.5', photo: '/images/...' }
export const testimonials = [];
