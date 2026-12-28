'use strict';

// The phone remote's page lives at remote.operecs.com (its own repository, operecs-remote). This address
// stays for good: installed versions of Operecs and Operecs Player make QR codes for it, and phones paired
// before the move have their keys here and in their Home Screen icons. It passes on what it knows. Keys and
// codes go behind the #, which no server ever sees.
//   k, kp   the phone's key for Operecs and for Operecs Player      p, a   a code just scanned
//   moved   "icon" when opened from a Home Screen icon: the new page then says to add it again

const hash = new URLSearchParams(location.hash.slice(1));
const kept = (name) => {
  try {
    return localStorage.getItem(name) || '';
  } catch {
    return ''; // no storage: the address has the keys
  }
};
const on = new URLSearchParams();
for (const [name, slot] of [['k', 'key'], ['kp', 'key-player']]) {
  const key = [hash.get(name), kept(slot)].find((x) => /^[\w-]{43}$/.test(x || ''));
  if (key) on.set(name, key);
}
for (const name of ['p', 'a']) if (hash.has(name)) on.set(name, hash.get(name));
on.set('moved', navigator.standalone || matchMedia('(display-mode: standalone)').matches ? 'icon' : '1');
location.replace(`https://remote.operecs.com/#${on}`);
