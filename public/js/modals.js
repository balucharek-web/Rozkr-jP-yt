(function () {
  'use strict';

  // ── Modal pomocy ──────────────────────────────────────────────────────────
  var helpOverlay = document.getElementById('helpModalOverlay');
  var helpButton = document.getElementById('helpButton');
  var helpCloseButton = helpOverlay ? helpOverlay.querySelector('.help-modal-close') : null;
  var lastFocusedHelp = null;

  window.openHelpModal = function () {
    if (!helpOverlay) return;
    lastFocusedHelp = document.activeElement;
    helpOverlay.style.display = 'flex';
    helpOverlay.setAttribute('aria-hidden', 'false');
    if (helpButton) helpButton.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';
    if (helpCloseButton) helpCloseButton.focus();
  };

  window.closeHelpModal = function () {
    if (!helpOverlay) return;
    helpOverlay.style.display = 'none';
    helpOverlay.setAttribute('aria-hidden', 'true');
    if (helpButton) helpButton.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    if (lastFocusedHelp && typeof lastFocusedHelp.focus === 'function') lastFocusedHelp.focus();
  };

  if (helpOverlay) {
    helpOverlay.addEventListener('click', function (e) {
      if (e.target === helpOverlay) window.closeHelpModal();
    });
  }

  // ── Modal kontaktowy (REST /api/contact zamiast google.script.run) ────────
  var contactOverlay = document.getElementById('contactModalOverlay');
  var contactForm = document.getElementById('contactForm');
  var contactSubmit = document.getElementById('contactFormSubmit');
  var contactStatus = document.getElementById('contactFormStatus');
  var contactClose = contactOverlay ? contactOverlay.querySelector('.contact-modal-close') : null;
  var lastFocusedContact = null;

  window.openContactModal = function () {
    if (!contactOverlay) return;
    lastFocusedContact = document.activeElement;
    if (contactStatus) { contactStatus.textContent = ''; contactStatus.className = 'contact-form-status'; }
    contactOverlay.style.display = 'flex';
    contactOverlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (contactClose) contactClose.focus();
  };

  window.closeContactModal = function () {
    if (!contactOverlay) return;
    contactOverlay.style.display = 'none';
    contactOverlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (lastFocusedContact && typeof lastFocusedContact.focus === 'function') lastFocusedContact.focus();
  };

  if (contactOverlay) {
    contactOverlay.addEventListener('click', function (e) {
      if (e.target === contactOverlay) window.closeContactModal();
    });
  }

  if (contactForm) {
    contactForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = ((document.getElementById('contactName') || {}).value || '').trim();
      var email = ((document.getElementById('contactEmail') || {}).value || '').trim();
      var message = ((document.getElementById('contactMessage') || {}).value || '').trim();
      if (!email || !message) {
        if (contactStatus) {
          contactStatus.textContent = 'Podaj adres e-mail i treść wiadomości.';
          contactStatus.className = 'contact-form-status is-error';
        }
        return;
      }
      if (contactSubmit) contactSubmit.disabled = true;
      if (contactStatus) { contactStatus.textContent = 'Wysyłanie wiadomości…'; contactStatus.className = 'contact-form-status'; }

      var restPromise = fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name, email: email, message: message })
      }).then(function (r) { return r.json(); }).catch(function () { return { ok: false }; });

      var fbPromise = (window.CutlistFirebase && typeof window.CutlistFirebase.submitContactMessage === 'function')
        ? window.CutlistFirebase.submitContactMessage({ name: name, email: email, message: message })
            .then(function () { return { ok: true }; })
            .catch(function (err) {
              console.warn('[contact] Błąd zapisu w Firestore:', err);
              return { ok: false };
            })
        : Promise.resolve({ ok: false });

      Promise.all([restPromise, fbPromise]).then(function (results) {
        if (contactSubmit) contactSubmit.disabled = false;
        var restRes = results[0];
        var fbRes = results[1];
        if ((restRes && restRes.ok) || (fbRes && fbRes.ok)) {
          contactForm.reset();
          if (contactStatus) {
            contactStatus.textContent = 'Dziękujemy! Wiadomość została wysłana.';
            contactStatus.className = 'contact-form-status is-success';
          }
          return;
        }
        if (contactStatus) {
          contactStatus.textContent = (restRes && restRes.error) || 'Nie udało się wysłać wiadomości.';
          contactStatus.className = 'contact-form-status is-error';
        }
      }).catch(function () {
        if (contactSubmit) contactSubmit.disabled = false;
        if (contactStatus) {
          contactStatus.textContent = 'Błąd połączenia z serwerem.';
          contactStatus.className = 'contact-form-status is-error';
        }
      });
    });
  }

  // ── Modal polityki prywatności ────────────────────────────────────────────
  var privacyOverlay = document.getElementById('privacyModalOverlay');
  var privacyClose = privacyOverlay ? privacyOverlay.querySelector('.privacy-modal-close') : null;
  var lastFocusedPrivacy = null;

  window.openPrivacyModal = function () {
    if (!privacyOverlay) return;
    lastFocusedPrivacy = document.activeElement;
    privacyOverlay.style.display = 'flex';
    privacyOverlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (privacyClose) privacyClose.focus();
  };

  window.closePrivacyModal = function () {
    if (!privacyOverlay) return;
    privacyOverlay.style.display = 'none';
    privacyOverlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    if (lastFocusedPrivacy && typeof lastFocusedPrivacy.focus === 'function') lastFocusedPrivacy.focus();
  };

  if (privacyOverlay) {
    privacyOverlay.addEventListener('click', function (e) {
      if (e.target === privacyOverlay) window.closePrivacyModal();
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (helpOverlay && helpOverlay.style.display !== 'none') window.closeHelpModal();
    if (contactOverlay && contactOverlay.style.display !== 'none') window.closeContactModal();
    if (privacyOverlay && privacyOverlay.style.display !== 'none') window.closePrivacyModal();
  });
})();
