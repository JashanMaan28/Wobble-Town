// The town's foliage look: the leaf and needle meshes from nature.glb (trees, pines, bushes) and the plaza's hedges
// (festival.glb). They bake light-on-top, shade-underneath vertex colours that the town multiplies by a colour per
// instance. Lit as they are, a round canopy's underside faces straight down, away from the sun and the sky, and with
// the baked shade on top of that it went nearly black even at noon. Two changes in the shader keep the shape but
// lift the shade:
//   - the baked shade is softened (a canopy's darkest is now a little over half its top, not a third), and
//   - every normal leans up toward the sky, the way a canopy of many small leaves catches light from above all over,
//     so undersides take the sky fill and part of the sun instead of only the dim ground bounce.
// Both work through the scene's own lights, so foliage still darkens at night and warms in the golden hour.

import * as THREE from 'three';

/** how far the baked shade is lifted toward white (0 = as baked, 1 = none) */
const SHADE_LIFT = 0.3;
/** how much "up" is added to each normal before it is normalised again (0 = true normals; over 1, so even a face
 * pointing straight down ends up facing a little upward, never a zero normal) */
const UP_LEAN = 1.05;

/** a foliage material: white, tinted by the vertex colours and the per-instance colour */
export function foliageMaterial(roughness = 0.85): THREE.MeshStandardMaterial {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness });
    m.onBeforeCompile = (s) => {
        s.vertexShader = s.vertexShader
            .replace('#include <beginnormal_vertex>', /* glsl */`
                vec3 objectNormal = normalize( normal + vec3( 0.0, ${UP_LEAN.toFixed(3)}, 0.0 ) );
                #ifdef USE_TANGENT
                    vec3 objectTangent = vec3( tangent.xyz );
                #endif`)
            .replace('#include <color_vertex>', /* glsl */`
                vColor = vec4( 1.0 );
                #if defined( USE_COLOR_ALPHA )
                    vColor.rgb *= mix( color.rgb, vec3( 1.0 ), ${SHADE_LIFT.toFixed(3)} );
                #elif defined( USE_COLOR )
                    vColor.rgb *= mix( color, vec3( 1.0 ), ${SHADE_LIFT.toFixed(3)} );
                #endif
                #ifdef USE_INSTANCING_COLOR
                    vColor.rgb *= instanceColor.rgb;
                #endif`);
    };
    m.customProgramCacheKey = () => `wt-foliage-${SHADE_LIFT}-${UP_LEAN}`;
    return m;
}
