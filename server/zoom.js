// Personal Zoom links. The website registers each student in the class meeting, and Zoom answers with a
// link for that student only. Needs a Server-to-Server OAuth app in the owner's Zoom account.
export const meetingId = (url) => {
  try {
    const u = new URL(url);
    return (/(^|\.)zoom\.us$/.test(u.hostname) && u.pathname.match(/^\/(?:j|w|s)\/(\d{9,12})\b/)?.[1]) || null;
  } catch { return null; }
};

export function createZoom(db, env) {
  const [account, id, secret] = ['ZOOM_ACCOUNT_ID', 'ZOOM_CLIENT_ID', 'ZOOM_CLIENT_SECRET'].map((k) => (env[k] || '').trim());
  const connected = !!(account && id && secret);
  // Only the tests set ZOOM_TEST_URL
  const authUrl = env.ZOOM_TEST_URL || 'https://zoom.us';
  const apiUrl = `${env.ZOOM_TEST_URL || 'https://api.zoom.us'}/v2`;
  let token = { until: 0 };

  async function read(r) {
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Zoom answered ${r.status}: ${data.message || data.reason || data.error || 'no reason given'}`);
    return data;
  }
  async function call(method, path, body) {
    if (Date.now() > token.until) {
      const data = await read(await fetch(`${authUrl}/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(account)}`, {
        method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}` }, signal: AbortSignal.timeout(15_000),
      }));
      token = { value: data.access_token, until: Date.now() + (data.expires_in - 60) * 1000 };
    }
    return read(await fetch(apiUrl + path, {
      method, headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    }));
  }

  // What is wrong with the meeting, or '' if only registered students can get in
  function problem(m) {
    if (![2, 8].includes(m.type)) return 'This meeting has no fixed time, so Zoom cannot give personal links for it. In Zoom, schedule a meeting with a date and time (it can repeat every week) and paste its link in the batch.';
    // 1 is "approve by hand": the website approves its own students, and a stranger who finds the link stays outside.
    if (m.settings?.approval_type !== 1) return 'Zoom registration with approval is not on for this meeting yet.';
    if (m.settings.allow_multiple_devices) return 'One personal link still works on several devices at once.';
    return '';
  }

  const making = new Map(); // so two quick clicks register a student once
  async function makeLink(user, meeting) {
    const saved = await db.get('SELECT join_url FROM zoom_links WHERE user_id = ? AND meeting_id = ?', [user.id, meeting]);
    if (saved) return saved.join_url;
    const wrong = problem(await call('GET', `/meetings/${meeting}`));
    if (wrong) throw new Error(wrong);
    const [first, ...rest] = user.name.trim().split(/\s+/);
    const made = await call('POST', `/meetings/${meeting}/registrants`, { email: user.email, first_name: first.slice(0, 64), last_name: rest.join(' ').slice(0, 64) || '.', auto_approve: true });
    let url = made.join_url;
    if (!url) {
      const who = [{ id: made.registrant_id, email: user.email }];
      await call('PUT', `/meetings/${meeting}/registrants/status`, { action: 'approve', registrants: who });
      for (let page = '', n = 0; !url && n < 10; n++) {
        const list = await call('GET', `/meetings/${meeting}/registrants?status=approved&page_size=300${page && `&next_page_token=${encodeURIComponent(page)}`}`);
        url = list.registrants?.find((x) => x.id === made.registrant_id)?.join_url;
        page = list.next_page_token;
        if (!page) break;
      }
    }
    if (!/^https:\/\//.test(url || '')) throw new Error('Zoom did not give a personal link');
    await db.run('INSERT INTO zoom_links (user_id, meeting_id, registrant_id, join_url) VALUES (?, ?, ?, ?)', [user.id, meeting, String(made.registrant_id || ''), url]);
    return url;
  }

  return {
    connected,
    async check(url) {
      const meeting = meetingId(url);
      if (!connected || !meeting) return { connected, meeting: !!meeting, problem: '' };
      try { return { connected, meeting: true, problem: problem(await call('GET', `/meetings/${meeting}`)) }; } catch (e) { return { connected, meeting: true, problem: e.message }; }
    },
    /** Turns on registration in the meeting. Zoom sends no emails, because those would contain the link. */
    async prepare(url) {
      const path = `/meetings/${meetingId(url)}`;
      const { type } = await call('GET', path);
      if (![2, 8].includes(type)) return problem({ type });
      await call('PATCH', path, {
        settings: {
          approval_type: 1, ...(type === 8 && { registration_type: 1 }), allow_multiple_devices: false, 
          // Students go straight in: their link is personal, so there is nobody to check at the door.
          waiting_room: false, join_before_host: false, meeting_authentication: false,
          registrants_email_notification: false, registrants_confirmation_email: false,
        },
      });
      return problem(await call('GET', path));
    },
    linkFor(user, meeting) {
      const key = `${user.id}:${meeting}`;
      if (!making.has(key)) making.set(key, makeLink(user, meeting).finally(() => making.delete(key)));
      return making.get(key);
    },
    /** Cancels personal links to classes this student is no longer in, and all of them if the account is locked. */
    async tidy(userId) {
      if (!connected) return;
      const mine = "JOIN batches b ON b.id = o.batch_id JOIN users u ON u.id = o.user_id";
      const paid = "WHERE o.user_id = ? AND o.status = 'approved' AND u.locked = 0";
      const keep = (await db.all(`SELECT b.join_url FROM orders o ${mine} ${paid} UNION SELECT p.join_url FROM orders o ${mine} JOIN planned_classes p ON p.batch_id = b.id ${paid}`, [userId, userId])).map((b) => meetingId(b.join_url));
      const links = await db.all('SELECT z.*, u.email FROM zoom_links z JOIN users u ON u.id = z.user_id WHERE z.user_id = ?', [userId]);
      for (const l of links.filter((x) => !keep.includes(x.meeting_id))) {
        try {
          await call('PUT', `/meetings/${l.meeting_id}/registrants/status`, { action: 'cancel', registrants: [{ id: l.registrant_id, email: l.email }] });
          await db.run('DELETE FROM zoom_links WHERE user_id = ? AND meeting_id = ?', [userId, l.meeting_id]);
        } catch (e) { console.error('Zoom link not cancelled:', e.message); }
      }
    },
  };
}
