// What Google and Facebook show for each page: the title, and the text under it (up to about 155 letters).
// The server puts these in the page (see server/seo.js) and the browser uses the titles in its tab.
export const BRAND = 'IELTS Captain';
export const FACEBOOK = 'https://www.facebook.com/ieltscaptain';
export const PAGES = {
  '/': ['IELTS Captain: Live Online IELTS Courses in Bangladesh', 'Join live online IELTS classes with Saidul Hasan. Learn Reading, Writing, Listening and Speaking, see batch times and join a free webinar.'],
  '/courses': [`Live IELTS Courses | ${BRAND}`, 'See our live online IELTS courses with prices, topics, class days and times. Choose a batch and join from anywhere in Bangladesh.'],
  '/webinar': [`Free IELTS Webinar | ${BRAND}`, 'Join our free live IELTS webinar. Learn how the test works, ask your questions and see how our live classes can help you.'],
  '/vocabulary': [`IELTS Vocabulary with Meanings and Examples | ${BRAND}`, 'Useful IELTS words by topic, with easy meanings and example sentences for Writing and Speaking.'],
  '/blogs': [`IELTS Tips and Guides | ${BRAND}`, 'Free tips and guides for your IELTS preparation.'],
  '/contact': [`Contact Us | ${BRAND}`, 'Ask about our live IELTS courses, batch times and fees. Call, message on WhatsApp or book a free consultation.'],
  '/refund': [`Refund Policy | ${BRAND}`, 'When you can get your money back for an IELTS Captain course, and how to ask for it.'],
  '/terms': [`Terms and Conditions | ${BRAND}`, 'The rules for using the IELTS Captain website and joining our live classes.'],
  '/privacy': [`Privacy Policy | ${BRAND}`, 'What IELTS Captain knows about you, why we need it and who else can see it.'],
  '/gallery': [`Gallery | ${BRAND}`, 'Photos from IELTS Captain.'],
};
// Pages for one person or one job. Google does not list these.
export const PRIVATE = {
  '/login': `Student login | ${BRAND}`, '/register': `Student registration | ${BRAND}`, '/forgot': `Forgot your password? | ${BRAND}`,
  '/dashboard': `My Dashboard | ${BRAND}`, '/admin': `Admin | ${BRAND}`, '/administrator': `Admin | ${BRAND}`,
};
