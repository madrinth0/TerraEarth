/**
 * Everything that lives can be picked up: each species has a body for the hand.
 * npx esbuild scripts/check-wildlife.mts --bundle --platform=node --format=esm --log-level=error --define:import.meta.glob=Object --define:import.meta.env='{}' | node --input-type=module
 */
import { buildCompleteAnimalGrabGeometry, WILDLIFE_HABITAT_RULES } from '../src/engine/wildlife';

const species = [...Object.keys(WILDLIFE_HABITAT_RULES), 'bird'];
for (const name of species) {
  const { geometry, halfHeight } = buildCompleteAnimalGrabGeometry(name);
  if (!geometry.attributes.position.count || !Number.isFinite(halfHeight)) throw new Error(`No body for ${name}`);
}
console.log(`${species.length} species can be picked up`);
