(function () {
  'use strict';
  if (window.yogaStoryEmailHintInstalled) return;
  if (!window.shoptet || !shoptet.scripts ||
      typeof shoptet.scripts.setCustomFunction !== 'function') return;
  window.yogaStoryEmailHintInstalled = true;
  var style = document.createElement('style');
  style.textContent = ".ys-email-hint {\n    box-sizing: border-box;\n    margin: 4px 0 8px;\n    padding: 0;\n    color: #69516c;\n    font-size: 12px;\n    line-height: 1.45;\n  }\n  .ys-email-hint[hidden] { display: none !important; }\n  .ys-email-hint p { display: inline; margin: 0 8px 0 0; }\n  .ys-email-hint-actions { display: inline-flex; flex-wrap: wrap; gap: 9px; }\n  .ys-email-hint-actions[hidden] { display: none !important; }\n  .ys-email-hint button {\n    padding: 0;\n    border: 0;\n    background: none;\n    color: inherit;\n    cursor: pointer;\n    font: inherit;\n    text-decoration: underline;\n    text-underline-offset: 2px;\n  }\n  .ys-email-hint button:first-child { font-weight: 700; }\n  .ys-email-hint button:focus-visible { outline: 2px solid #342b35; outline-offset: 2px; }";
  document.head.appendChild(style);

  // Správné domény: překlepy s jedním znakem nebo přehozenými písmeny se dopočítají.
  var providers = [
    'gmail.com', 'seznam.cz', 'email.cz', 'post.cz', 'centrum.cz',
    'atlas.cz', 'outlook.com', 'hotmail.com', 'icloud.com', 'yahoo.com'
  ];
  // Běžné platné koncovky. Ty se nepřepisují na jinou koncovku.
  var realEndings = ['cz', 'sk', 'com', 'net', 'org', 'eu', 'co', 'io', 'ai',
    'info', 'de', 'pl', 'uk', 'me', 'app', 'shop', 'online', 'cm'];

  var approvedEmail = '';

  function oneEdit(a, b) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > 1) return 2;
    var i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    if (a.length === b.length) {
      if (a.slice(i + 1) === b.slice(i + 1)) return 1;
      if (a[i] === b[i + 1] && a[i + 1] === b[i] &&
          a.slice(i + 2) === b.slice(i + 2)) return 1;
    } else if (a.length > b.length && a.slice(i + 1) === b.slice(i)) return 1;
    else if (b.length > a.length && a.slice(i) === b.slice(i + 1)) return 1;
    return 2;
  }

  function suggestion(value) {
    var email = value.trim();
    var at = email.lastIndexOf('@');
    if (at < 1 || at !== email.indexOf('@') || /\s/.test(email)) return null;
    var domain = email.slice(at + 1).toLowerCase();
    var dot = domain.lastIndexOf('.');
    if (dot < 1 || dot === domain.length - 1 || domain.indexOf('.') !== dot) return null;
    var name = domain.slice(0, dot);
    var ending = domain.slice(dot + 1);
    if (providers.indexOf(domain) !== -1) return null;
    var knownName = providers.some(function (provider) {
      return provider.slice(0, provider.lastIndexOf('.')) === name;
    });
    if (realEndings.indexOf(ending) !== -1 && knownName) return null;
    var best = null;
    var bestScore = 3;
    for (var i = 0; i < providers.length; i++) {
      var candidate = providers[i];
      var candidateDot = candidate.lastIndexOf('.');
      var candidateEnding = candidate.slice(candidateDot + 1);
      if (knownName && name !== candidate.slice(0, candidateDot)) continue;
      if (ending !== candidateEnding && realEndings.indexOf(ending) !== -1) continue;
      var nameScore = oneEdit(name, candidate.slice(0, candidateDot));
      var endingScore = oneEdit(ending, candidateEnding);
      if (nameScore > 1 || endingScore > 1) continue;
      var score = nameScore + endingScore;
      if (score < bestScore) { best = candidate; bestScore = score; }
      else if (score === bestScore) best = null; // Stejně pravděpodobné návrhy raději nezobrazovat.
    }
    return best ? email.slice(0, at + 1) + best : null;
  }

  function checkoutEmail(form) {
    if (!form || !form.querySelector || !form.querySelector('#submit-order')) return null;
    return form.querySelector('input[name="email"], input#email');
  }

  function hideHint(input) {
    var hint = input && input.parentNode && input.parentNode.querySelector('.ys-email-hint');
    if (hint) hint.hidden = true;
  }

  function showHint(input, corrected, onSubmit) {
    var container = input.parentNode;
    if (!container) return;
    var hint = container.querySelector('.ys-email-hint');
    if (!hint) {
      hint = document.createElement('div');
      hint.className = 'ys-email-hint';
      hint.setAttribute('role', 'status');
      var message = document.createElement('p');
      var actions = document.createElement('div');
      actions.className = 'ys-email-hint-actions';
      var fix = document.createElement('button');
      fix.type = 'button';
      var keep = document.createElement('button');
      keep.type = 'button';
      keep.textContent = 'Ponechat';
      actions.appendChild(fix);
      actions.appendChild(keep);
      hint.appendChild(message);
      hint.appendChild(actions);
      container.appendChild(hint);

      fix.addEventListener('click', function () {
        var proposed = suggestion(input.value);
        if (!proposed) { hideHint(input); return; }
        var blocked = hint.dataset.blockedSubmit === 'true';
        input.value = proposed;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        if (blocked) {
          hint.querySelector('p').textContent = 'E-mail opraven. Nyní můžete dokončit objednávku.';
          hint.querySelector('.ys-email-hint-actions').hidden = true;
          hint.hidden = false;
        } else hideHint(input);
      });
      keep.addEventListener('click', function () {
        approvedEmail = input.value.trim();
        if (hint.dataset.blockedSubmit === 'true') {
          hint.querySelector('p').textContent = 'E-mail ponechán. Nyní můžete dokončit objednávku.';
          hint.querySelector('.ys-email-hint-actions').hidden = true;
        } else hideHint(input);
      });
    }
    hint.querySelector('p').textContent = 'Neměl být Váš e-mail ' + corrected + '?';
    hint.querySelector('.ys-email-hint-actions').hidden = false;
    hint.querySelector('button').textContent = 'Opravit';
    hint.dataset.blockedSubmit = onSubmit ? 'true' : 'false';
    hint.style.marginLeft = Math.max(0, Math.round(input.getBoundingClientRect().left -
      container.getBoundingClientRect().left)) + 'px';
    hint.style.maxWidth = Math.round(input.getBoundingClientRect().width) + 'px';
    hint.hidden = false;
    if (onSubmit) hint.scrollIntoView({ block: 'nearest' });
  }

  document.addEventListener('focusout', function (event) {
    var input = event.target;
    if (!input || !input.matches || !input.matches('input[name="email"], input#email')) return;
    if (!checkoutEmail(input.form)) return;
    var proposed = suggestion(input.value);
    if (proposed && approvedEmail !== input.value.trim()) showHint(input, proposed, false);
    else hideHint(input);
  });

  document.addEventListener('input', function (event) {
    var input = event.target;
    if (!input || !input.matches || !input.matches('input[name="email"], input#email')) return;
    if (approvedEmail !== input.value.trim()) approvedEmail = '';
    hideHint(input);
  });

  shoptet.scripts.setCustomFunction('postSuccessfulValidation', function (shoptetForm) {
    var form = shoptetForm && (shoptetForm.nodeType === 1 ? shoptetForm : shoptetForm[0]);
    var input = checkoutEmail(form);
    if (!input) return;
    var proposed = suggestion(input.value);
    if (!proposed || approvedEmail === input.value.trim()) {
      hideHint(input);
      return;
    }
    showHint(input, proposed, true);
    return false; // Shoptet zastaví pouze tento pokus o odeslání.
  });
}());
