(function () {
  'use strict';

  var currentUser = null;
  var pendingCalculateArgs = null;

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = String(str == null ? '' : str);
    return div.innerHTML;
  }

  function renderHeaderPanel() {
    var textEl = document.getElementById('quotaPanelText');
    var authGroup = document.getElementById('quotaPanelAuthGroup');
    var accountGroup = document.getElementById('quotaPanelAccountGroup');
    var adminBtn = document.getElementById('quotaPanelAdminBtn');
    if (!textEl) return;

    if (!currentUser) {
      if (authGroup) authGroup.style.display = 'flex';
      if (accountGroup) accountGroup.style.display = 'none';
      if (adminBtn) adminBtn.style.display = 'none';
      textEl.textContent = 'Nie zalogowano';
      return;
    }

    if (authGroup) authGroup.style.display = 'none';
    if (accountGroup) accountGroup.style.display = 'flex';
    if (adminBtn) adminBtn.style.display = currentUser.isAdmin ? 'inline-flex' : 'none';

    if (currentUser.isAdmin) {
      textEl.textContent = currentUser.email + ' (Admin)';
    } else if (currentUser.allowed) {
      textEl.textContent = currentUser.email;
    } else {
      textEl.textContent = 'Oczekuje na dostęp';
    }
  }

  function renderAccountStatusBox() {
    var box = document.getElementById('accountStatusBox');
    if (!box || !currentUser) return;
    var accessText = currentUser.isAdmin
      ? '<span style="color:#166534;font-weight:600">Administrator (pełny dostęp)</span>'
      : currentUser.allowed
        ? '<span style="color:#166534;font-weight:600">Dostęp aktywny</span>'
        : '<span style="color:#b45309;font-weight:600">Brak dostępu — poproś administratora o dodanie adresu e-mail do listy uprawnionych.</span>';
    box.innerHTML =
      '<div><b>Konto Google:</b> ' + escapeHtml(currentUser.email || '') + '</div>' +
      '<div><b>Status:</b> ' + accessText + '</div>';
  }

  function showAccountModalState(state) {
    var loggedOut = document.getElementById('accountModalLoggedOut');
    var loggedIn = document.getElementById('accountModalLoggedIn');
    if (loggedOut) loggedOut.style.display = state === 'loggedOut' ? 'block' : 'none';
    if (loggedIn) loggedIn.style.display = state === 'loggedIn' ? 'block' : 'none';
  }

  function setAuthMessage(text, kind) {
    var msg = document.getElementById('accountModalMessage');
    if (!msg) return;
    msg.textContent = text || '';
    msg.className = 'billing-modal-message' + (kind ? ' ' + kind : '');
  }

  window.showBillingNotice = function (text) {
    setAuthMessage(text, 'quota-error');
    var boxMsg = document.getElementById('accountLoggedInNotice');
    if (boxMsg) {
      boxMsg.textContent = text || '';
      boxMsg.className = 'billing-modal-message quota-error';
    }
  };

  window.openAccountModal = function () {
    var overlay = document.getElementById('accountModalOverlay');
    if (!overlay) return;
    overlay.style.display = 'flex';
    if (currentUser) {
      renderAccountStatusBox();
      showAccountModalState('loggedIn');
    } else {
      setAuthMessage('');
      showAccountModalState('loggedOut');
    }
  };

  window.closeAccountModal = function () {
    var overlay = document.getElementById('accountModalOverlay');
    if (overlay) overlay.style.display = 'none';
    pendingCalculateArgs = null;
  };

  window.loginWithGoogle = function () {
    if (!window.CutlistFirebase || typeof window.CutlistFirebase.signInWithGoogle !== 'function') {
      setAuthMessage('Trwa uruchamianie logowania Google. Spróbuj ponownie za chwilę.', 'quota-error');
      return;
    }
    var btn = document.getElementById('accountGoogleSubmitBtn');
    if (btn) btn.disabled = true;
    setAuthMessage('Otwieranie okna logowania Google…');
    window.CutlistFirebase.signInWithGoogle()
      .then(function (fbUser) {
        if (btn) btn.disabled = false;
        currentUser = fbUser;
        renderHeaderPanel();
        renderAccountStatusBox();
        if (fbUser.allowed || fbUser.isAdmin) {
          var overlay = document.getElementById('accountModalOverlay');
          if (overlay) overlay.style.display = 'none';
          var args = pendingCalculateArgs;
          pendingCalculateArgs = null;
          if (args && typeof window.calculate === 'function') {
            window.calculate.apply(null, args);
          }
        } else {
          showAccountModalState('loggedIn');
        }
      })
      .catch(function (err) {
        if (btn) btn.disabled = false;
        var code = (err && err.code) || '';
        if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
          setAuthMessage('Logowanie zostało anulowane.');
          return;
        }
        setAuthMessage('Nie udało się zalogować przez Google: ' + ((err && err.message) || 'błąd'), 'quota-error');
      });
  };

  window.refreshAccessStatus = function () {
    if (!window.CutlistFirebase || typeof window.CutlistFirebase.refreshCurrentUser !== 'function') return;
    window.CutlistFirebase.refreshCurrentUser().then(function (fbUser) {
      currentUser = fbUser;
      renderHeaderPanel();
      renderAccountStatusBox();
      var boxMsg = document.getElementById('accountLoggedInNotice');
      if (boxMsg) {
        if (fbUser && (fbUser.allowed || fbUser.isAdmin)) {
          boxMsg.textContent = 'Dostęp został aktywowany!';
          boxMsg.className = 'billing-modal-message quota-success';
        } else {
          boxMsg.textContent = 'Twoje konto wciąż czeka na dodanie przez administratora.';
          boxMsg.className = 'billing-modal-message quota-error';
        }
      }
    });
  };

  window.logoutAccount = function () {
    if (window.CutlistFirebase) {
      window.CutlistFirebase.signOut().catch(function () {});
    }
    currentUser = null;
    window.closeAccountModal();
    renderHeaderPanel();
  };

  window.openAdminPanel = function () {
    window.location.href = './admin.html';
  };

  // Bramka calculate() — sprawdza dane wejściowe oraz dostęp (zalogowanie + biała lista)
  function installCalculateGate() {
    if (typeof window.calculate !== 'function') return;
    var originalCalculate = window.calculate;
    window.calculate = async function (options) {
      if (typeof window.hasValidCalculationInputsForGate === 'function' && !window.hasValidCalculationInputsForGate()) {
        return;
      }
      if (!currentUser) {
        pendingCalculateArgs = [options];
        window.openAccountModal();
        setAuthMessage('Zaloguj się kontem Google, aby uruchomić obliczenia rozkroju.');
        return;
      }
      if (!currentUser.allowed && !currentUser.isAdmin) {
        window.openAccountModal();
        window.showBillingNotice('Twoje konto nie znajduje się na liście uprawnionych użytkowników. Poproś administratora o dodanie adresu e-mail.');
        return;
      }
      return originalCalculate(options);
    };
  }

  function bindFirebaseAuth() {
    if (!window.CutlistFirebase || typeof window.CutlistFirebase.onAuthChange !== 'function') return;
    if (bindFirebaseAuth._bound) return;
    bindFirebaseAuth._bound = true;
    window.CutlistFirebase.onAuthChange(function (fbUser) {
      currentUser = fbUser;
      renderHeaderPanel();
      renderAccountStatusBox();
    });
  }

  function init() {
    var accOverlay = document.getElementById('accountModalOverlay');
    if (accOverlay) {
      accOverlay.addEventListener('mousedown', function (e) {
        if (e.target === accOverlay) window.closeAccountModal();
      });
    }
    installCalculateGate();
    bindFirebaseAuth();
    window.addEventListener('cutlist:firebase-ready', bindFirebaseAuth);
    renderHeaderPanel();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
