'use strict';

// Each language's common shop phrases. Tests use the same script the speech service writes in.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCommand } = require('../lib/commands');
const { parseSale } = require('../lib/parse');

test('Kannada: sale, udhaar and payment', () => {
  assert.deepEqual(parseSale('ಎರಡು ಚಹಾ, ಐದು ಸಮೋಸ, 100 ರೂಪಾಯಿ').items, [{ name: 'ಚಹಾ', qty: 2 }, { name: 'ಸಮೋಸ', qty: 5 }]);
  assert.deepEqual(parseCommand('ರಮೇಶ್ ಗೆ 200 ಸಾಲ'), { type: 'udhaar', customer: 'ರಮೇಶ್', amount: 200 });
  assert.equal(parseCommand('ರಮೇಶ 50 ಕೊಟ್ಟ').type, 'payment');
});

test('Tamil: sale and udhaar', () => {
  assert.deepEqual(parseSale('ஒன்று டீ, மூன்று வடை, 50 ரூபாய்').items, [{ name: 'டீ', qty: 1 }, { name: 'வடை', qty: 3 }]);
  assert.deepEqual(parseCommand('ரமேஷ்க்கு 200 கடன்'), { type: 'udhaar', customer: 'ரமேஷ்', amount: 200 });
});

test('Telugu: sale and udhaar', () => {
  assert.deepEqual(parseSale('రెండు టీ, మూడు వడ, 60 రూపాయలు').items, [{ name: 'టీ', qty: 2 }, { name: 'వడ', qty: 3 }]);
  assert.deepEqual(parseCommand('రమేష్ కి 200 అప్పు'), { type: 'udhaar', customer: 'రమేష్', amount: 200 });
});

test('Marathi: sale and udhaar', () => {
  assert.equal(parseSale('दोन चहा, तीन वडा, 40 रुपये').amount, 40);
  assert.deepEqual(parseCommand('रमेशला 200 उधार'), { type: 'udhaar', customer: 'रमेश', amount: 200 });
});

test('Bengali: sale and udhaar', () => {
  assert.deepEqual(parseSale('দুই চা, তিন সিঙ্গারা, 30 টাকা').items, [{ name: 'চা', qty: 2 }, { name: 'সিঙ্গারা', qty: 3 }]);
  assert.deepEqual(parseCommand('রমেশ কে 200 ধার'), { type: 'udhaar', customer: 'রমেশ', amount: 200 });
});

test('Gujarati: sale and udhaar', () => {
  assert.deepEqual(parseSale('બે ચા, ત્રણ સમોસા, 50 રૂપિયા').items, [{ name: 'ચા', qty: 2 }, { name: 'સમોસા', qty: 3 }]);
  assert.deepEqual(parseCommand('રમેશને 200 ઉધાર'), { type: 'udhaar', customer: 'રમેશ', amount: 200 });
});

test('Punjabi: sale and udhaar', () => {
  assert.deepEqual(parseSale('ਦੋ ਚਾਹ, ਤਿੰਨ ਸਮੋਸੇ, 40 ਰੁਪਏ').items, [{ name: 'ਚਾਹ', qty: 2 }, { name: 'ਸਮੋਸੇ', qty: 3 }]);
  assert.deepEqual(parseCommand('ਰਮੇਸ਼ ਨੂੰ 200 ਉਧਾਰ'), { type: 'udhaar', customer: 'ਰਮੇਸ਼', amount: 200 });
});

test('Malayalam: sale and udhaar, with the name ending kept whole', () => {
  assert.deepEqual(parseSale('രണ്ട് ചായ, മൂന്ന് സമോസ, 60 രൂപ').items, [{ name: 'ചായ', qty: 2 }, { name: 'സമോസ', qty: 3 }]);
  assert.deepEqual(parseCommand('രമേശിന് 200 കടം'), { type: 'udhaar', customer: 'രമേശ', amount: 200 });
});

test('Hindi and English still work alongside the other languages', () => {
  assert.deepEqual(parseCommand('Ramesh ko 200 udhaar'), { type: 'udhaar', customer: 'ramesh', amount: 200 });
  assert.equal(parseCommand('aaj kitna becha').type, 'total');
  assert.equal(parseSale('तीन चाय, दो समोसा, १५० रुपये').amount, 150);
});

test('Odia: sale, udhaar, payment', () => {
  assert.deepEqual(parseSale('ଦୁଇ ଚା, ତିନି ସମୋସା, 50 ଟଙ୍କା').items, [{ name: 'ଚା', qty: 2 }, { name: 'ସମୋସା', qty: 3 }]);
  assert.deepEqual(parseCommand('ରମେଶଙ୍କୁ 200 ଉଧାର'), { type: 'udhaar', customer: 'ରମେଶ', amount: 200 });
  assert.equal(parseCommand('ରମେଶ 50 ଦେଲା').type, 'payment');
});

test('Assamese: udhaar and sale', () => {
  assert.deepEqual(parseCommand('রমেশ লৈ 200 ধাৰ'), { type: 'udhaar', customer: 'রমেশ', amount: 200 });
  assert.equal(parseSale('দুটা চা, তিনিটা সিঙাৰা, 30 টকা').items.length, 2);
});

test('Urdu: sale, udhaar and balance, with the Arabic comma', () => {
  assert.deepEqual(parseSale('دو چائے، تین سموسے، 50 روپے').items, [{ name: 'چائے', qty: 2 }, { name: 'سموسے', qty: 3 }]);
  assert.deepEqual(parseCommand('رمیش کو 200 ادھار'), { type: 'udhaar', customer: 'رمیش', amount: 200 });
  assert.equal(parseCommand('رمیش کے باقی کتنی').type, 'balance');
});
