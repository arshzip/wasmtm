/* Sand, earth and rock, as GLSL: the same on the track's hills, the plain and the rocks, so one goes over into the other. */

/** Needs `v2Noise`, `v2Stones` (the asphalt's picture: small stones) and `v2World`. */
export const desertGlsl = /* glsl */ `
  /* how layers of rock lie above each other, by height (m): each its own colour */
  vec3 v2Layers(float h, float soft) {
    float a = texture2D(v2Noise, vec2(h / 150.0, 0.37)).r;
    float b = texture2D(v2Noise, vec2(h / 44.0, 0.81)).g;
    float d = texture2D(v2Noise, vec2(h / 9.0, 0.23)).g;
    vec3 c = mix(vec3(0.30, 0.070, 0.026), vec3(0.50, 0.150, 0.056), smoothstep(0.34, 0.62, a));
    /* a few pale bands, a few dark ones */
    c = mix(c, vec3(0.66, 0.34, 0.175), smoothstep(0.60, 0.70, b) * 0.75 * soft);
    c = mix(c, vec3(0.150, 0.042, 0.022), smoothstep(0.38, 0.30, b) * 0.65 * soft);
    c *= 0.86 + d * 0.28;
    return c;
  }
  /* loose ground: red sand and paler dust in broad patches, stones in it. bend: how the surface leans (x, z) */
  vec3 v2Sand(vec2 xz, float far, out float rough, out vec2 bend) {
    vec4 n1 = texture2D(v2Noise, xz / 410.0);
    vec4 n2 = texture2D(v2Noise, xz / 57.0 + n1.rg * 0.2);
    vec4 n3 = texture2D(v2Noise, xz / 7.3);
    vec4 s1 = texture2D(v2Stones, xz / 2.3);
    vec4 s2 = texture2D(v2Stones, xz.yx / 6.1 + 0.3);
    float fine = 1.0 - smoothstep(25.0, 130.0, far);
    vec3 c = mix(vec3(0.36, 0.098, 0.034), vec3(0.50, 0.185, 0.073), smoothstep(0.30, 0.70, n1.r * 0.5 + n2.r * 0.5));
    c = mix(c, vec3(0.58, 0.285, 0.135), smoothstep(0.52, 0.80, n2.g * 0.6 + n1.g * 0.4) * 0.7);
    c *= 0.80 + n3.g * 0.36;
    /* stones lying about, in places */
    float stony = smoothstep(0.50, 0.68, n2.b * 0.3 + n1.b * 0.2 + n2.r * 0.5);
    float stone = smoothstep(0.60, 0.74, s2.b) * stony * fine;
    c = mix(c, mix(vec3(0.20, 0.085, 0.048), vec3(0.50, 0.30, 0.19), s1.g), stone * 0.8);
    /* ripples the wind made */
    float ripple = sin(dot(xz, vec2(2.1, 1.1)) + n2.r * 34.0 + n3.r * 5.0);
    float blown = (1.0 - stony) * fine * smoothstep(0.42, 0.62, n1.a);
    c *= 1.0 + ripple * 0.055 * blown;
    bend = (s1.rg - 0.5) * (0.35 + stony * 0.6) * fine + (s2.rg - 0.5) * 0.4 * fine + vec2(0.88, 0.47) * cos(dot(xz, vec2(2.1, 1.1)) + n2.r * 34.0 + n3.r * 5.0) * 0.16 * blown;
    rough = 0.93 - stone * 0.16;
    return c;
  }
`;
