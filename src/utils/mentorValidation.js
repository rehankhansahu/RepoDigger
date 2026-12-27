import { t } from './i18n.js';

export const MENTOR_REQUEST_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 80,
  INSTITUTION_MAX: 120,
  REASON_MIN: 10,
  REASON_MAX: 500,
};

export function validateMentorRequestInput({ fullName = '', institution = '', reason = '' } = {}) {
  const trimmedName = String(fullName || '').trim();
  const trimmedInstitution = String(institution || '').trim();
  const trimmedReason = String(reason || '').trim();

  if (
    trimmedName.length < MENTOR_REQUEST_LIMITS.NAME_MIN ||
    trimmedName.length > MENTOR_REQUEST_LIMITS.NAME_MAX
  ) {
    return { valid: false, errorCode: 'INVALID_NAME' };
  }
  if (trimmedInstitution.length > MENTOR_REQUEST_LIMITS.INSTITUTION_MAX) {
    return { valid: false, errorCode: 'INVALID_INSTITUTION' };
  }
  if (
    trimmedReason.length < MENTOR_REQUEST_LIMITS.REASON_MIN ||
    trimmedReason.length > MENTOR_REQUEST_LIMITS.REASON_MAX
  ) {
    return { valid: false, errorCode: 'INVALID_REASON' };
  }

  return {
    valid: true,
    errorCode: null,
    cleaned: {
      fullName: trimmedName,
      institution: trimmedInstitution,
      reason: trimmedReason,
    },
  };
}

export function getFriendlyMentorRequestError(err, language = 'en') {
  const msg = String(err?.message || err || '');
  const upper = msg.toUpperCase();
  if (upper.includes('MENTOR_REQUEST_PENDING')) {
    return t(language, 'mentorApproval.errPending');
  }
  if (upper.includes('TOO_MANY_REQUESTS')) {
    return t(language, 'mentorApproval.errTooMany');
  }
  if (upper.includes('INVALID_INPUT')) {
    return t(language, 'mentorApproval.errInvalidInput');
  }
  if (upper.includes('ACCOUNT_RESTRICTED')) {
    return t(language, 'mentorApproval.errRestricted');
  }
  if (upper.includes('MENTOR_ALREADY_APPROVED')) {
    return t(language, 'mentorApproval.errAlreadyApproved');
  }
  if (upper.includes('READ_ONLY')) {
    return t(language, 'mentorApproval.errReadOnly');
  }
  return msg || t(language, 'mentorApproval.errInvalidInput');
}
