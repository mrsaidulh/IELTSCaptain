// "Forgot password": a 6-digit code goes by SMS to the phone number saved in the account.
import bcrypt from 'bcryptjs';
import { createSmsCodes } from './smsCodes.js';
import { fail } from './validate.js';

export function createPasswordReset(db, env, sendCode) {
  const codes = createSmsCodes(db, env, 'password_resets', 'reset');
  // The admin password cannot be changed by SMS: whoever holds that phone would control the website.
  const find = (mail) => db.get("SELECT id, name, email, phone, role FROM users WHERE email = ? AND role = 'student' AND locked = 0", [mail]);

  return {
    /** Runs after the answer has gone out, so nobody can see from it whether the account exists. */
    async request(mail) {
      const user = await find(mail);
      const code = user && await codes.create(user.id);
      if (code) await sendCode(user.phone, code);
    },

    /** Changes the password and returns the student. Every older login stops working. */
    async finish(mail, code, password) {
      const user = await find(mail);
      if (!user || !(await codes.use(user.id, code))) fail(400, 'That code is not correct or has expired. Please ask for a new one.');
      // Whole seconds, like the login tokens it is compared with
      await db.run('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', [await bcrypt.hash(password, 10), Math.floor(Date.now() / 1000), user.id]);
      return user;
    },
  };
}
