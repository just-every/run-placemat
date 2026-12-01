const token = new URLSearchParams(location.hash.slice(1)).get('token');
if (location.hash) history.replaceState(history.state, '', location.pathname);
const choices = document.querySelector('#sms-choices');
const notice = document.querySelector('#notice');
const buttons = [...choices.querySelectorAll('[data-withdraw]')];
const labels = {granted: 'Allowed', unrecorded: 'No permission recorded', withdrawn: 'Withdrawn'};

async function update(purpose) {
  for (const button of buttons) button.disabled = true;
  try {
    const response = await fetch('/api/public/sms-preferences/' + (purpose ? 'withdraw' : 'status'), {
      method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({token, purpose}),
    });
    const view = await response.json();
    if (!response.ok) throw new Error(view.error);
    document.querySelector('#sms-phone').textContent = 'Phone ending in ' + view.phoneEnding;
    for (const button of buttons) {
      const kind = button.dataset.withdraw;
      choices.querySelector(`[data-sms-status="${kind}"]`).textContent = labels[view[kind]];
      button.hidden = view[kind] !== 'granted';
    }
    choices.hidden = false;
    notice.textContent = purpose ? 'Text preference updated.' : '';
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    for (const button of buttons) button.disabled = false;
  }
}

for (const button of buttons) button.addEventListener('click', () => update(button.dataset.withdraw));
if (token) update();
else notice.textContent = 'Open the private text preferences link from your booking confirmation.';
