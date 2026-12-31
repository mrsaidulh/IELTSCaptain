// The privacy, terms and refund pages. These are the first texts; the admin can change them under Policies,
// and then the changed text is in the database. "# " starts a heading, "- " a point, an empty line a new paragraph.
const FIRST = Date.UTC(2026, 11, 26);

const POLICIES = {
  refund: ['Refund Policy', `This page says when you can get your money back. Please read it before you pay.

# Before your first class
You can cancel at any time before the first class of your batch. We return the full amount you paid.

# After the classes have started
We do not return money after the first class of your batch has started. If the class time no longer suits you, ask us to move you to another batch of the same course. We do this when that batch has a free seat.

# If we cancel
- If we cancel a whole batch before it starts, you can choose another batch or get the full amount back.
- If we cancel one class, we teach it on another day.

# Wrong or double payments
If you paid twice or sent too much, we return the extra amount.

# How to ask
Send us a message on WhatsApp or by email with your name, mobile number, course and Transaction ID. We send the money to the bKash or Nagad number you paid from, within 7 working days after we agree to the refund.

# Free webinars
Our webinars are free, so there is nothing to refund.`],

  terms: ['Terms and Conditions', `These are the rules for using this website and joining our classes. When you make an account or pay for a course, you agree to them.

# Your account
- Give your real name, email address and mobile number. We use them to contact you about your classes.
- Your account is only for you. Do not share your password or your account.
- If you are under 18, ask a parent or guardian before you join and pay.

# Joining a course
- Your course opens after we have checked your payment.
- You join one batch, with the class days and times shown for it. Seats are limited.
- The price is the one shown at checkout when you pay.

# Live classes
- All classes are live and online. We do not give recordings of the classes.
- You join from your dashboard, on one device. You can change this device up to 2 times in 30 days with an SMS code.
- We may change the time or date of a class. You see the change in your dashboard.
- Come on time, and be polite to your teacher and to other students.

# What is not allowed
- Sharing your account, a class link or your seat with another person.
- Recording a class, or copying or selling our class materials.
- Disturbing a class or treating other people badly.

If someone breaks these rules, we can lock the account. For a serious case we can end the course for that person without a refund.

# Your result
We teach you how to prepare for IELTS. Your score depends on your own work and on the test day, so we cannot promise a band score. IELTS Captain is a private teaching service. We are not part of the organisations that own IELTS.

# Refunds
Our Refund Policy says when you can get your money back.

# Changes and law
We can change these rules. The newest version is always on this page. The laws of Bangladesh apply.`],

  privacy: ['Privacy Policy', `This page says what we know about you, why we need it and who else can see it.

# What we collect
- Your account: name, email address, mobile number and password. The password is saved in a form that nobody can read.
- Your payments: amount, method, the number you paid from and the Transaction ID. We never ask for your PIN or OTP of bKash or Nagad.
- Your classes: your batch, when you joined, your attendance, your practice test scores and the lessons you finished.
- Your review, if you write one. After we approve it, everyone can see it on our website with your name.
- Your logins: time, IP address and type of device. We keep this login history for 180 days.
- Messages and forms: what you write to us, and the number you leave to hear about a course or a webinar.
- Where you came from: if you click one of our ads, we remember which ad it was.

# Why we need it
- To give you your course and let you into your live classes.
- To check payments and answer your questions.
- To send you SMS about payments, classes and login codes, and to contact you about our courses and webinars.
- To protect your account and stop people from sharing classes.
- To learn which ads bring students.

# Who else gets it
We do not sell your information. We use these services, and each gets only what it needs:
- Zoom, for the live classes: your name and email address.
- Our SMS company: your mobile number and the text of the SMS.
- Facebook (Meta) and Google, to measure our ads: your name, email address and mobile number in a coded form, and what happened, such as "new student". When you send us a form, Meta also gets your internet address and browser type.
- The companies that run our server and protect our website.

We can also give information when the law asks for it.

# Cookies
We use a cookie to keep you logged in and one to recognise your class device. If you came from an ad, we save its click number and a short code in your browser for up to 90 days, and the same in our own student system. If you message us on WhatsApp, the code is in your first message, so we know which ad brought you. Facebook (Meta) sets cookies on our public pages to see which ads bring people here.

# Your choices
- You can ask us what we know about you, and ask us to correct or delete it. We may have to keep payment records.
- You can tell us at any time to stop sending you offers.

# Children
If you are under 18, ask a parent or guardian before you give us your information.

# Contact
For any question about your information, write to us by email or WhatsApp.`],
};

export function createPolicies(db) {
  const make = (slug, row) => ({ slug, title: POLICIES[slug][0], body: row?.body || POLICIES[slug][1], updated_at: Number(row?.updated_at) || FIRST });
  return {
    get: async (slug) => (Object.hasOwn(POLICIES, slug) ? make(slug, await db.get('SELECT * FROM policies WHERE slug = ?', [slug])) : null),
    async all() {
      const rows = await db.all('SELECT * FROM policies');
      return Object.keys(POLICIES).map((slug) => make(slug, rows.find((r) => r.slug === slug)));
    },
    async save(slug, body) {
      if (!Object.hasOwn(POLICIES, slug)) return;
      await db.run('DELETE FROM policies WHERE slug = ?', [slug]);
      await db.run('INSERT INTO policies (slug, body, updated_at) VALUES (?, ?, ?)', [slug, body, Date.now()]);
    },
  };
}
