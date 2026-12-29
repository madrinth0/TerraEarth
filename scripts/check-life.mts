// npx esbuild scripts/check-life.mts --bundle --platform=node --format=esm --log-level=error | node --input-type=module
import assert from 'node:assert/strict';
import { CARS, Garage, Ledger, LIFE_KEY, MEMORY, PURSE, readLife } from '../src/engine/life/ledger';
import { landmarkAt } from '../src/engine/life/news';

const kept: Record<string, string> = {};
const store = { get: (k: string) => kept[k] ?? null, set: (k: string, v: string) => { kept[k] = v; } };
const ledger = new Ledger(store), garage = new Garage(ledger, () => 'Here');
const again = () => new Ledger(store).save;

assert.equal(ledger.money, PURSE);
assert(!ledger.spend(PURSE + 1) && !ledger.spend(-5) && !ledger.spend(NaN) && ledger.money === PURSE);
ledger.earn(-50); ledger.earn(NaN);
assert.equal(ledger.money, PURSE);
ledger.earn(20000);

// Cars: paid once, kept, sold for less than they cost, and only by their owner.
const model = CARS[1], before = ledger.money, car = garage.buy(model.id)!;
assert.equal(ledger.money, before - model.price);
assert.equal(garage.buy('no such car'), null);
garage.drive(car.id, true); assert.equal(garage.parked().length, 0);
garage.drive(car.id, false); assert.equal(garage.parked().length, 1);
const hot = garage.steal({ colorHex: 'nonsense', subKind: 'suv' })!;
assert(hot.stolen && garage.worth(hot) < hot.price * 0.5 && /^#/.test(hot.color));
assert.equal(again().cars.length, 2);
const poor = ledger.money, got = garage.sell(car.id);
assert(got > 0 && got < model.price && ledger.money === poor + got && garage.sell(car.id) === 0 && ledger.money === poor + got);

// Homes: one can be bought, squatted in, bought after that, moved between and left.
const flat = { key: '1,2', label: 'Flat', place: 'Here', type: 'apartment', seed: 7, x: 1, y: 0.2, z: 2, yaw: 0, price: ledger.homePrice('apartment', 7, 'Here') };
assert(ledger.squat(flat) && !ledger.squat(flat) && ledger.home?.how === 'squat');
assert.equal(ledger.save.spawn!.z, 6);
const rich = ledger.money;
assert(ledger.buyHome(flat) && !ledger.buyHome(flat) && ledger.money === rich - flat.price && ledger.save.homes.length === 1);
assert(ledger.squat({ ...flat, key: '9,9', x: 9 }) && ledger.home!.key === '9,9');
assert.equal(ledger.leaveHome('9,9'), 0);
assert.equal(ledger.home!.key, '1,2');
assert.deepEqual(again(), ledger.save);
assert(ledger.leaveHome('1,2') < flat.price && ledger.home === null && ledger.save.spawn === null);

// The town remembers for a while: homes are cheaper, cars dearer.
const calm = ledger.homePrice('house', 3, 'Here');
ledger.save.news.push({ kind: 'landmark', place: 'Here', what: 'the tower', line: '', at: ledger.save.clock });
assert(ledger.homePrice('house', 3, 'Here') < calm && ledger.homePrice('house', 3, 'There') === calm && garage.priceOf(model) > model.price);
ledger.save.clock += MEMORY + 1;
assert.equal(ledger.homePrice('house', 3, 'Here'), calm);

assert.equal(landmarkAt('paris', 5, 5), 'the Eiffel Tower');
assert.equal(landmarkAt('paris', 500, 5), null);

// Nothing that can be in the store may stop the game.
for (const bad of [null, '', 'null', '[]', '{', '7', '{"money":-5,"homes":5,"cars":[null,{"id":1}],"spawn":[],"news":[{}],"home":"x"}', '{"money":"1e9","spawn":{"x":null,"y":0,"z":0,"yaw":0,"place":"a"},"homes":[{"key":"a"}]}']) {
  const save = readLife(bad);
  assert.equal(save.money, PURSE); assert.equal(save.homes.length + save.cars.length + save.news.length, 0); assert.equal(save.spawn, null); assert.equal(save.home, null);
}
assert(LIFE_KEY in kept);
console.log('life: money, cars, homes, memory and broken saves are fine');
