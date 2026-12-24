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
  // Paste your Trustpilot page link to show the badge on reviews.
  trustpilotUrl: '',
};

export const stats = [
  ['200+', 'Students Completed'],
  ['450+', 'Active Students'],
  ['4', 'Online Courses'],
  ['90%', 'Success Rate'],
  ['100%', 'Positive Feedback'],
];

// PLACEHOLDERS from the design: replace with real student reviews before going live.
const sample = {
  title: 'Achieved My Dream Band Score!',
  text: `Thanks to ${site.name}, I scored a Band 8 in my first attempt! The instructors are incredibly knowledgeable, and the mock tests were just like the real exam. Highly recommend this course to anyone preparing for IELTS.`,
  name: 'Ahad Mia',
  role: 'UI UX Designer',
  photo: '/images/student.webp',
};
export const testimonials = [sample, sample, sample, sample];
