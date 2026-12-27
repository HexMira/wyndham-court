// Allocation-conscious column-major matrix helpers for WebGL.
// All functions write into caller-owned arrays and return the output array.

export const Z_UP = Object.freeze([0, 0, 1]);

export function createMat4() {
  const out = new Float32Array(16);
  out[0] = 1;
  out[5] = 1;
  out[10] = 1;
  out[15] = 1;
  return out;
}

export function mat4Identity(out) {
  out[0] = 1;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  out[5] = 1;
  out[6] = 0;
  out[7] = 0;
  out[8] = 0;
  out[9] = 0;
  out[10] = 1;
  out[11] = 0;
  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
  return out;
}

/**
 * Writes a right-handed OpenGL perspective matrix.
 * fovY is in radians. near must be positive; far may be Infinity.
 */
export function mat4Perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY * 0.5);

  out[0] = f / aspect;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = 0;
  out[5] = f;
  out[6] = 0;
  out[7] = 0;
  out[8] = 0;
  out[9] = 0;
  out[11] = -1;
  out[12] = 0;
  out[13] = 0;
  out[15] = 0;

  if (far === Infinity) {
    out[10] = -1;
    out[14] = -2 * near;
  } else {
    const nf = 1 / (near - far);
    out[10] = (far + near) * nf;
    out[14] = 2 * far * near * nf;
  }

  return out;
}

/**
 * Writes a right-handed world-to-view matrix. The default up axis is +Z.
 * A deterministic fallback axis is used when the view direction is parallel
 * to the requested up vector, including a straight-down z-up aerial view.
 */
export function mat4LookAt(out, eye, target, up = Z_UP) {
  const ex = eye[0];
  const ey = eye[1];
  const ez = eye[2];

  let zx = ex - target[0];
  let zy = ey - target[1];
  let zz = ez - target[2];
  let length = Math.hypot(zx, zy, zz);
  if (!(length > 1e-12)) {
    throw new RangeError('lookAt requires eye and target to be different points.');
  }
  length = 1 / length;
  zx *= length;
  zy *= length;
  zz *= length;

  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  length = Math.hypot(xx, xy, xz);

  if (!(length > 1e-12)) {
    // Pick the cardinal axis least aligned with the view direction.
    const ax = Math.abs(zx);
    const ay = Math.abs(zy);
    const az = Math.abs(zz);
    let ux = 0;
    let uy = 0;
    let uz = 0;
    if (ax <= ay && ax <= az) ux = 1;
    else if (ay <= az) uy = 1;
    else uz = 1;

    xx = uy * zz - uz * zy;
    xy = uz * zx - ux * zz;
    xz = ux * zy - uy * zx;
    length = Math.hypot(xx, xy, xz);
  }

  length = 1 / length;
  xx *= length;
  xy *= length;
  xz *= length;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  out[0] = xx;
  out[1] = yx;
  out[2] = zx;
  out[3] = 0;
  out[4] = xy;
  out[5] = yy;
  out[6] = zy;
  out[7] = 0;
  out[8] = xz;
  out[9] = yz;
  out[10] = zz;
  out[11] = 0;
  out[12] = -(xx * ex + xy * ey + xz * ez);
  out[13] = -(yx * ex + yy * ey + yz * ez);
  out[14] = -(zx * ex + zy * ey + zz * ez);
  out[15] = 1;
  return out;
}

/** Writes out = a * b. out may alias a or b. */
export function mat4Multiply(out, a, b) {
  const a00 = a[0];
  const a01 = a[1];
  const a02 = a[2];
  const a03 = a[3];
  const a10 = a[4];
  const a11 = a[5];
  const a12 = a[6];
  const a13 = a[7];
  const a20 = a[8];
  const a21 = a[9];
  const a22 = a[10];
  const a23 = a[11];
  const a30 = a[12];
  const a31 = a[13];
  const a32 = a[14];
  const a33 = a[15];

  const b00 = b[0];
  const b01 = b[1];
  const b02 = b[2];
  const b03 = b[3];
  const b10 = b[4];
  const b11 = b[5];
  const b12 = b[6];
  const b13 = b[7];
  const b20 = b[8];
  const b21 = b[9];
  const b22 = b[10];
  const b23 = b[11];
  const b30 = b[12];
  const b31 = b[13];
  const b32 = b[14];
  const b33 = b[15];

  out[0] = a00 * b00 + a10 * b01 + a20 * b02 + a30 * b03;
  out[1] = a01 * b00 + a11 * b01 + a21 * b02 + a31 * b03;
  out[2] = a02 * b00 + a12 * b01 + a22 * b02 + a32 * b03;
  out[3] = a03 * b00 + a13 * b01 + a23 * b02 + a33 * b03;
  out[4] = a00 * b10 + a10 * b11 + a20 * b12 + a30 * b13;
  out[5] = a01 * b10 + a11 * b11 + a21 * b12 + a31 * b13;
  out[6] = a02 * b10 + a12 * b11 + a22 * b12 + a32 * b13;
  out[7] = a03 * b10 + a13 * b11 + a23 * b12 + a33 * b13;
  out[8] = a00 * b20 + a10 * b21 + a20 * b22 + a30 * b23;
  out[9] = a01 * b20 + a11 * b21 + a21 * b22 + a31 * b23;
  out[10] = a02 * b20 + a12 * b21 + a22 * b22 + a32 * b23;
  out[11] = a03 * b20 + a13 * b21 + a23 * b22 + a33 * b23;
  out[12] = a00 * b30 + a10 * b31 + a20 * b32 + a30 * b33;
  out[13] = a01 * b30 + a11 * b31 + a21 * b32 + a31 * b33;
  out[14] = a02 * b30 + a12 * b31 + a22 * b32 + a32 * b33;
  out[15] = a03 * b30 + a13 * b31 + a23 * b32 + a33 * b33;
  return out;
}

/**
 * Converts the renderer's z-up orbit camera into a world-space eye point.
 * yaw=0 places the eye on -Y; positive pitch raises it toward +Z.
 */
export function orbitEyeZUp(out, target, yaw, pitch, distance) {
  const cp = Math.cos(pitch);
  out[0] = target[0] + Math.sin(yaw) * cp * distance;
  out[1] = target[1] - Math.cos(yaw) * cp * distance;
  out[2] = target[2] + Math.sin(pitch) * distance;
  return out;
}

// Short aliases keep the helpers convenient without changing their semantics.
export const identity = mat4Identity;
export const perspective = mat4Perspective;
export const lookAt = mat4LookAt;
export const multiply = mat4Multiply;
