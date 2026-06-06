/* ================================================================
   NeoBank — js/api.js  v3.0
   Couche API complète : auth, account, transactions, loans, admin
   Compatible avec l'ensemble des pages du frontend NeoBank
   ================================================================ */

const API_BASE = 'https://neobank-backend-n749.onrender.com/api/v1';
// ↑ Remplacez par votre URL backend Render

/* ----------------------------------------------------------------
   STORAGE — clés localStorage
   ---------------------------------------------------------------- */
const STORAGE = {
  TOKEN:   'accessToken',
  REFRESH: 'refreshToken',
  USER:    'user',
};

/* ----------------------------------------------------------------
   HELPER : requête HTTP avec JWT auto
   ---------------------------------------------------------------- */
async function _fetch(path, opts = {}) {
  const token = localStorage.getItem(STORAGE.TOKEN);
  const headers = { 'Content-Type': 'application/json', ...opts.headers };
  if (token) headers['Authorization'] = 'Bearer ' + token;

  let res = await fetch(API_BASE + path, { ...opts, headers });

  // Token expiré → tenter refresh
  if (res.status === 401) {
    const refresh = localStorage.getItem(STORAGE.REFRESH);
    if (refresh) {
      const rr = await fetch(API_BASE + '/auth/refresh-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: refresh }),
      });
      if (rr.ok) {
        const rd = await rr.json();
        _saveSession(rd);
        headers['Authorization'] = 'Bearer ' + (rd.accessToken || rd.token);
        res = await fetch(API_BASE + path, { ...opts, headers });
      } else {
        _clearSession();
        window.location.href = _authPath('login.html');
        return null;
      }
    } else {
      _clearSession();
      window.location.href = _authPath('login.html');
      return null;
    }
  }

  const data = await res.json();

  if (!res.ok) {
    const err = new Error(data.message || 'Erreur serveur');
    err.status = res.status;
    err.data   = data;
    throw err;
  }

  return data;
}

/* ----------------------------------------------------------------
   HELPER : chemin relatif vers les pages auth
   ---------------------------------------------------------------- */
function _authPath(page) {
  // Détecter si on est dans un sous-dossier (app/)
  return window.location.pathname.includes('/app/') ? '../' + page : page;
}

/* ----------------------------------------------------------------
   SESSION
   ---------------------------------------------------------------- */
function _saveSession(data) {
  const token = data.accessToken || data.token;
  if (token)        localStorage.setItem(STORAGE.TOKEN,   token);
  if (data.refreshToken) localStorage.setItem(STORAGE.REFRESH, data.refreshToken);
  if (data.user)    localStorage.setItem(STORAGE.USER,    JSON.stringify(_normalizeUser(data.user)));
}

function _clearSession() {
  [STORAGE.TOKEN, STORAGE.REFRESH, STORAGE.USER].forEach(k => localStorage.removeItem(k));
}

// Normalise le user pour que le frontend reçoive les bons champs
function _normalizeUser(u) {
  if (!u) return null;
  return {
    ...u,
    isSuspended: !u.isActive,
    kycStatus:   _kycStatus(u.verificationStatus),
    balance:     u.balance || 0,
  };
}

function _kycStatus(vs) {
  const map = {
    pending_email: 'email_pending',
    pending_phone: 'phone_pending',
    pending_kyc:   'pending',
    kyc_submitted: 'under_review',
    kyc_rejected:  'rejected',
    active:        'verified',
    suspended:     'suspended',
  };
  return map[vs] || vs || 'pending';
}

/* ----------------------------------------------------------------
   AUTH GUARDS
   ---------------------------------------------------------------- */
function requireAuth(redirectPage) {
  const token = localStorage.getItem(STORAGE.TOKEN);
  if (!token) {
    window.location.href = _authPath(redirectPage || 'login.html');
    return false;
  }
  return true;
}

function requireAdmin() {
  const user = API.getCurrentUser();
  if (!user || !['admin','superadmin'].includes(user.role)) {
    window.location.href = _authPath('dashboard.html');
    return false;
  }
  return true;
}

/* ================================================================
   OBJET API PRINCIPAL
   ================================================================ */
const API = {

  /* ── UTILITAIRES ──────────────────────────────────────────── */
  getCurrentUser() {
    try { return JSON.parse(localStorage.getItem(STORAGE.USER)); }
    catch { return null; }
  },

  redirectToLogin() {
    _clearSession();
    window.location.href = _authPath('login.html');
  },

  // Compatibilité : API.post(path, body) appelé depuis login.html / register.html
  async post(path, body) {
    return _fetch(path, { method: 'POST', body: JSON.stringify(body) });
  },

  /* ── AUTH ─────────────────────────────────────────────────── */
  auth: {
    async login(email, password, twoFactorToken) {
      const data = await _fetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, twoFactorToken }),
      });
      _saveSession(data);
      return data;
    },

    async register(payload) {
      const data = await _fetch('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      _saveSession(data);
      return data;
    },

    async me() {
      const data = await _fetch('/auth/me');
      if (data.user) {
        const normalized = _normalizeUser(data.user);
        localStorage.setItem(STORAGE.USER, JSON.stringify(normalized));
        return { ...data, user: normalized };
      }
      return data;
    },

    async logout() {
      try { await _fetch('/auth/logout', { method: 'POST' }); } catch {}
      _clearSession();
    },

    async forgotPassword(email) {
      return _fetch('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
    },

    async resetPassword(token, password, confirmPassword) {
      return _fetch('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password, confirmPassword }),
      });
    },

    async changePassword(currentPassword, newPassword) {
      return _fetch('/auth/change-password', {
        method: 'PATCH',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    },

    async updateProfile(data) {
      const res = await _fetch('/auth/update-profile', {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      if (res.user) {
        const normalized = _normalizeUser(res.user);
        localStorage.setItem(STORAGE.USER, JSON.stringify(normalized));
      }
      return res;
    },

    // 2FA
    async setup2FA()         { return _fetch('/auth/2fa/setup'); },
    async verify2FA(token)   { return _fetch('/auth/2fa/verify',  { method: 'POST', body: JSON.stringify({ token }) }); },
    async disable2FA(token)  { return _fetch('/auth/2fa/disable', { method: 'POST', body: JSON.stringify({ token }) }); },
    async get2FAStatus()     { return _fetch('/auth/2fa/status'); },
  },

  /* ── VÉRIFICATION KYC ─────────────────────────────────────── */
  verification: {
    async getStatus()           { return _fetch('/verification/status'); },
    async sendEmailOTP()        { return _fetch('/verification/send-email-otp', { method: 'POST' }); },
    async verifyEmailOTP(code)  { return _fetch('/verification/verify-email-otp', { method: 'POST', body: JSON.stringify({ code }) }); },
    async sendPhoneOTP(phone)   { return _fetch('/verification/send-phone-otp',   { method: 'POST', body: JSON.stringify({ phone }) }); },
    async verifyPhoneOTP(code)  { return _fetch('/verification/verify-phone-otp', { method: 'POST', body: JSON.stringify({ code }) }); },
    async submitKYC(payload)    { return _fetch('/verification/submit-kyc',        { method: 'POST', body: JSON.stringify(payload) }); },
  },

  /* ── COMPTE ───────────────────────────────────────────────── */
  account: {
    async get() {
      const data = await _fetch('/accounts/me');
      // Normaliser pour le frontend
      const acc = data.account;
      return {
        account: acc ? {
          ...acc,
          balance:          acc.balance    || 0,
          bic:              acc.bic        || 'NEOBKFRPXXX',
          type:             acc.type       || 'checking',
          status:           acc.isActive   ? 'active' : 'suspended',
          card: acc.card || {
            lastFourDigits: '••••',
            expiryDate:     '••/••',
            type:           'VISA',
          },
        } : null,
        user: _normalizeUser(data.user),
      };
    },

    async getStats() {
      // L'endpoint /accounts/stats retourne les données mensuelles
      try {
        const data = await _fetch('/accounts/stats');
        return data;
      } catch {
        // Fallback : calculer depuis les transactions
        const txData = await _fetch('/transactions?limit=100');
        return _buildStatsFromTx(txData.transactions || []);
      }
    },

    async getStatement(months = 1) {
      const res = await fetch(API_BASE + '/accounts/statement?months=' + months, {
        headers: { 'Authorization': 'Bearer ' + localStorage.getItem(STORAGE.TOKEN) },
      });
      return res; // Retourner le response brut pour le PDF
    },
  },

  /* ── TRANSACTIONS ─────────────────────────────────────────── */
  transactions: {
    async list(params) {
      const qs = params || 'limit=20&page=1';
      const data = await _fetch('/transactions?' + qs);
      return {
        ...data,
        transactions: (data.transactions || []).map(_normalizeTransaction),
      };
    },

    async transfer({ recipientEmail, recipientIban, amount, description }) {
      // Accepter IBAN ou email
      const body = { amount, description };
      if (recipientEmail) body.recipientEmail = recipientEmail;
      if (recipientIban)  body.recipientIban  = recipientIban;
      return _fetch('/transactions/transfer', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },

    async deposit({ amount, description }) {
      return _fetch('/transactions/deposit', {
        method: 'POST',
        body: JSON.stringify({ amount, description }),
      });
    },

    async get(id) {
      return _fetch('/transactions/' + id);
    },

    async getSummary() {
      return _fetch('/transactions/summary');
    },
  },

  /* ── PRÊTS ────────────────────────────────────────────────── */
  loans: {
    async list() {
      const data = await _fetch('/loans/me');
      return {
        ...data,
        loans: (data.loans || []).map(_normalizeLoan),
      };
    },

    async get(id) {
      const data = await _fetch('/loans/' + id);
      return {
        ...data,
        loan: data.loan ? _normalizeLoanDetail(data.loan) : null,
      };
    },

    async apply({ amount, durationMonths, type, purpose }) {
      const data = await _fetch('/loans', {
        method: 'POST',
        body: JSON.stringify({
          amount,
          duration: durationMonths,
          type,
          purpose,
        }),
      });
      return {
        ...data,
        loan: data.loan ? _normalizeLoan(data.loan) : null,
      };
    },

    async repay(id) {
      return _fetch('/loans/' + id + '/repay', { method: 'POST' });
    },

    async simulate(amount, durationMonths, rate) {
      return _fetch(`/loans/simulate?amount=${amount}&duration=${durationMonths}${rate ? '&rate=' + rate : ''}`);
    },
  },

  /* ── ADMIN ────────────────────────────────────────────────── */
  admin: {
    async getStats() {
      const data = await _fetch('/admin/dashboard');
      // Transformer le format backend → format attendu par le frontend
      const s = data.stats || {};
      return {
        stats: {
          users: {
            total:     s.totalUsers  || 0,
            active:    s.activeUsers || 0,
            suspended: (s.totalUsers || 0) - (s.activeUsers || 0),
          },
          transactions: {
            totalVolume: s.monthlyVolume     || 0,
            count:       s.monthlyTxCount    || 0,
          },
          loans: {
            active:  s.approvedLoans || 0,
            pending: s.pendingLoans  || 0,
            total:   (s.approvedLoans || 0) + (s.pendingLoans || 0),
          },
          dailyFlow:    await _getDailyFlow(),
          recentUsers:  (data.recentUsers || []).map(u => ({
            ...u,
            isSuspended: !u.isActive,
            kycStatus:   _kycStatus(u.verificationStatus),
          })),
          recentLoans:  (data.recentTx || [])
            .filter(tx => tx.description?.toLowerCase().includes('prêt'))
            .slice(0, 5),
        },
      };
    },

    async getUsers(params) {
      const data = await _fetch('/admin/users?' + (params || ''));
      return {
        ...data,
        users: (data.users || []).map(u => ({
          ...u,
          isSuspended: !u.isActive,
          kycStatus:   _kycStatus(u.verificationStatus),
          balance:     u.balance || 0,
        })),
      };
    },

    async getUser(id) {
      const data = await _fetch('/admin/users/' + id);
      const txData = await _fetch('/admin/accounts/' + id).catch(() => ({ transactions: [] }));
      return {
        user:    { ...data.user, isSuspended: !data.user?.isActive, kycStatus: _kycStatus(data.user?.verificationStatus) },
        account: data.account,
        loans:   data.loans || [],
        recentTransactions: (txData.transactions || []).slice(0, 5).map(_normalizeTransaction),
      };
    },

    async suspendUser(id, { reason } = {}) {
      const user = await _fetch('/admin/users/' + id);
      const isSuspended = !user.user?.isActive;
      const path = isSuspended ? '/admin/users/' + id + '/reactivate' : '/admin/users/' + id + '/suspend';
      return _fetch(path, { method: 'PATCH', body: JSON.stringify({ reason }) });
    },

    async getLoans(params) {
      const data = await _fetch('/admin/loans?' + (params || ''));
      return {
        ...data,
        loans: (data.loans || []).map(_normalizeLoanAdmin),
      };
    },

    async approveLoan(id, { note } = {}) {
      return _fetch('/admin/loans/' + id + '/approve', {
        method: 'PATCH',
        body: JSON.stringify({ reason: note }),
      });
    },

    async rejectLoan(id, { reason } = {}) {
      return _fetch('/admin/loans/' + id + '/reject', {
        method: 'PATCH',
        body: JSON.stringify({ reason }),
      });
    },

    async creditAccount({ userId, amount, description, direction }) {
      const path = direction === 'debit' ? '/admin/accounts/debit' : '/admin/accounts/credit';
      return _fetch(path, {
        method: 'POST',
        body: JSON.stringify({ userId, amount, description }),
      });
    },

    async getLogs(params) {
      const data = await _fetch('/admin/audit-logs?' + (params || ''));
      return {
        ...data,
        logs: (data.logs || []).map(l => ({
          ...l,
          performedBy: l.user || { email: 'système' },
          targetUser:  l.details?.email ? { email: l.details.email } : null,
          description: _logDescription(l.action, l.details),
          severity:    _logSeverity(l.action),
        })),
      };
    },

    // KYC admin
    async getKYCList(params) { return _fetch('/admin/kyc?' + (params || '')); },
    async getKYCDetail(id)   { return _fetch('/admin/kyc/' + id); },
    async approveKYC(id, note) { return _fetch('/admin/kyc/' + id + '/approve', { method: 'PATCH', body: JSON.stringify({ note }) }); },
    async rejectKYC(id, reason){ return _fetch('/admin/kyc/' + id + '/reject',  { method: 'PATCH', body: JSON.stringify({ reason }) }); },

    async sendReminder(id) { return _fetch('/admin/unverified-users/' + id + '/remind', { method: 'POST' }); },
  },
};

/* ================================================================
   NORMALISEURS INTERNES
   ================================================================ */

function _normalizeTransaction(tx) {
  if (!tx) return tx;
  return {
    ...tx,
    direction: tx.type === 'credit' ? 'credit' : 'debit',
    amount:    tx.amount || 0,
  };
}

function _normalizeLoan(loan) {
  if (!loan) return loan;
  const principal    = loan.principalAmount || loan.amount || 0;
  const months       = loan.durationMonths  || loan.duration || 0;
  const rate         = loan.annualInterestRate || loan.interestRate || 5.5;
  const monthly      = loan.monthlyPayment || _calcMonthly(principal, rate, months);
  const totalCost    = monthly * months;
  const totalInterest= parseFloat((totalCost - principal).toFixed(2));

  return {
    ...loan,
    loanNumber:         loan.loanNumber    || _genLoanNumber(loan),
    principalAmount:    principal,
    durationMonths:     months,
    annualInterestRate: rate,
    monthlyPayment:     monthly,
    totalInterest,
    borrower:           loan.user          || loan.borrower,
    appliedAt:          loan.appliedAt     || loan.createdAt,
    repaymentProgress:  loan.repaymentProgress || 0,
    amountPaid:         loan.amountPaid    || 0,
    remainingBalance:   loan.remainingBalance || principal,
    status:             _normalizeLoanStatus(loan.status),
  };
}

function _normalizeLoanDetail(loan) {
  const base     = _normalizeLoan(loan);
  const schedule = loan.amortizationSchedule || _buildSchedule(base.principalAmount, base.annualInterestRate, base.durationMonths, base.appliedAt);
  const nextIdx  = schedule.findIndex(s => !s.isPaid);
  return {
    ...base,
    amortizationSchedule:  schedule,
    nextDueDate:           schedule[nextIdx]?.dueDate || null,
    nextInstallmentNumber: schedule[nextIdx]?.installmentNumber || null,
  };
}

function _normalizeLoanAdmin(loan) {
  const base = _normalizeLoan(loan);
  return {
    ...base,
    borrower: loan.user || loan.borrower || {},
    reviewedBy: loan.approvedBy || loan.rejectedBy || null,
  };
}

function _normalizeLoanStatus(status) {
  const map = {
    pending:   'pending',
    approved:  'active',
    disbursed: 'active',
    rejected:  'rejected',
    closed:    'paid',
    active:    'active',
    paid:      'paid',
  };
  return map[status] || status;
}

function _genLoanNumber(loan) {
  const d = new Date(loan.createdAt || Date.now());
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const id = String(loan._id || '').slice(-4).toUpperCase();
  return `LN-${y}${m}-${id}`;
}

function _calcMonthly(principal, annualRate, months) {
  if (!months) return 0;
  const r = annualRate / 100 / 12;
  if (r === 0) return parseFloat((principal / months).toFixed(2));
  return parseFloat((principal * (r * Math.pow(1+r, months)) / (Math.pow(1+r, months) - 1)).toFixed(2));
}

function _buildSchedule(principal, rate, months, startDate) {
  const r        = rate / 100 / 12;
  const monthly  = _calcMonthly(principal, rate, months);
  let balance    = principal;
  const rows     = [];
  const start    = startDate ? new Date(startDate) : new Date();

  for (let i = 1; i <= months; i++) {
    const interest = parseFloat((balance * r).toFixed(2));
    let   cap      = parseFloat((monthly - interest).toFixed(2));
    if (i === months) cap = parseFloat(balance.toFixed(2));
    balance = Math.max(0, parseFloat((balance - cap).toFixed(2)));
    const dueDate = new Date(start);
    dueDate.setMonth(dueDate.getMonth() + i);
    rows.push({
      installmentNumber: i,
      dueDate:           dueDate.toISOString(),
      principalPayment:  Math.abs(cap),
      interestPayment:   Math.abs(interest),
      totalPayment:      parseFloat((Math.abs(cap) + Math.abs(interest)).toFixed(2)),
      remainingBalance:  balance,
      isPaid:            false,
    });
  }
  return rows;
}

async function _getDailyFlow() {
  try {
    const data = await _fetch('/admin/transactions?limit=100');
    const flow = {};
    (data.transactions || []).forEach(tx => {
      const day = tx.createdAt ? tx.createdAt.slice(0, 10) : '';
      if (!day) return;
      if (!flow[day]) flow[day] = { _id: day, credits: 0, debits: 0 };
      if (tx.type === 'credit') flow[day].credits += tx.amount;
      else                       flow[day].debits  += tx.amount;
    });
    return Object.values(flow).sort((a, b) => a._id.localeCompare(b._id)).slice(-30);
  } catch { return []; }
}

function _buildStatsFromTx(txs) {
  const now      = new Date();
  const months   = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      label:   d.toLocaleDateString('fr-FR', { month: 'short' }),
      credits: 0,
      debits:  0,
    });
  }
  txs.forEach(tx => {
    const d   = new Date(tx.createdAt);
    const idx = 5 - (now.getMonth() - d.getMonth() + 12 * (now.getFullYear() - d.getFullYear()));
    if (idx >= 0 && idx < 6) {
      if (tx.type === 'credit') months[idx].credits += tx.amount;
      else                       months[idx].debits  += tx.amount;
    }
  });
  return { stats: { monthly: months, categories: [] } };
}

function _logDescription(action, details) {
  const map = {
    UPDATE_USER:     `Modification utilisateur : ${details?.email || ''}`,
    SUSPEND_USER:    `Suspension : ${details?.email || ''}`,
    REACTIVATE_USER: `Réactivation : ${details?.email || ''}`,
    ADMIN_CREDIT:    `Crédit de ${details?.amount || 0}€ sur ${details?.email || ''}`,
    ADMIN_DEBIT:     `Débit de ${details?.amount || 0}€ sur ${details?.email || ''}`,
    APPROVE_LOAN:    `Prêt approuvé — ${details?.loanId || ''}`,
    REJECT_LOAN:     `Prêt refusé — raison : ${details?.reason || ''}`,
    CHANGE_ROLE:     `Rôle changé → ${details?.newRole || ''} pour ${details?.email || ''}`,
    MANUAL_REMINDER: `Relance envoyée à ${details?.email || ''}`,
    KYC_APPROVED:    `KYC approuvé pour ${details?.email || ''}`,
    KYC_REJECTED:    `KYC rejeté pour ${details?.email || ''}`,
  };
  return map[action] || action;
}

function _logSeverity(action) {
  const critical = ['SUSPEND_USER', 'KYC_REJECTED', 'ADMIN_DEBIT'];
  const high     = ['APPROVE_LOAN', 'REJECT_LOAN', 'ADMIN_CREDIT', 'CHANGE_ROLE', 'KYC_APPROVED'];
  const medium   = ['UPDATE_USER', 'REACTIVATE_USER', 'MANUAL_REMINDER'];
  if (critical.includes(action)) return 'critical';
  if (high.includes(action))     return 'high';
  if (medium.includes(action))   return 'medium';
  return 'low';
}

/* ================================================================
   UTILITAIRES UI — disponibles globalement
   ================================================================ */

function formatCurrency(amount) {
  if (typeof amount !== 'number') amount = parseFloat(amount) || 0;
  return '€' + amount.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(date) {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
}

function formatDateTime(date) {
  if (!date) return '—';
  return new Date(date).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function formatRelative(date) {
  if (!date) return '—';
  const diff = (Date.now() - new Date(date)) / 1000;
  if (diff < 60)     return 'À l\'instant';
  if (diff < 3600)   return `Il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400)  return `Il y a ${Math.floor(diff / 3600)} h`;
  return formatDate(date);
}

function statusBadge(status) {
  const map = {
    // Compte
    active:        '<span class="badge badge-success">Actif</span>',
    suspended:     '<span class="badge badge-danger">Suspendu</span>',
    inactive:      '<span class="badge badge-neutral">Inactif</span>',
    // KYC
    verified:      '<span class="badge badge-success">Vérifié ✓</span>',
    email_pending: '<span class="badge badge-warning">Email ⏳</span>',
    phone_pending: '<span class="badge badge-warning">Tél. ⏳</span>',
    pending:       '<span class="badge badge-warning">En attente</span>',
    under_review:  '<span class="badge badge-info">En cours</span>',
    rejected:      '<span class="badge badge-danger">Rejeté</span>',
    // Prêts
    'active-loan': '<span class="badge badge-success">Actif</span>',
    paid:          '<span class="badge badge-neutral">Remboursé</span>',
    approved:      '<span class="badge badge-success">Approuvé</span>',
    disbursed:     '<span class="badge badge-success">Versé</span>',
    kyc_rejected:  '<span class="badge badge-danger">Rejeté</span>',
  };
  return map[status] || `<span class="badge badge-neutral">${status}</span>`;
}

function txIcon(type) {
  const map = {
    transfer_in:       '⬆',
    transfer_out:      '⬇',
    deposit:           '💳',
    withdrawal:        '💸',
    loan_disbursement: '◎',
    loan_repayment:    '◎',
    admin_credit:      '✚',
    admin_debit:       '✦',
    card_payment:      '💳',
  };
  return map[type] || '⟳';
}

function showToast(message, type = 'info', duration = 4000) {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.innerHTML = `
    <div class="toast-content">
      <span class="toast-icon">${type === 'success' ? '✓' : type === 'error' ? '✕' : type === 'warning' ? '⚠' : 'ℹ'}</span>
      <span class="toast-message">${message}</span>
    </div>
    <button class="toast-close" onclick="this.parentElement.remove()">✕</button>
  `;
  container.appendChild(toast);
  setTimeout(() => { if (toast.parentElement) toast.remove(); }, duration);
  return toast;
}

function debounce(fn, delay) {
  let timer;
  return function(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}
