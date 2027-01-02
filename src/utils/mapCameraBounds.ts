export interface CameraPanBoundsInput {
  worldW: number;
  worldD: number;
  distance: number;
  pitch: number;
  yaw: number;
  fovDeg: number;
  aspect: number;
  lookAtY?: number;
}

export interface CameraPanBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function clampVal(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len <= 1e-8) return [0, 0, -1];
  return [x / len, y / len, z / len];
}

function cross3(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): [number, number, number] {
  return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
}

/**
 * Computes dynamic camera pan bounds on the ground plane (y = 0) so the
 * viewport frustum stays inside the 3D map footprint across zoom levels,
 * tilt angles, yaw rotations, and aspect ratios.
 */
export function computeCameraPanBounds(input: CameraPanBoundsInput): CameraPanBounds {
  const halfW = input.worldW * 0.5;
  const halfD = input.worldD * 0.5;
  const lookY = input.lookAtY ?? 0.8;

  const horiz = input.distance * Math.cos(input.pitch);
  const camX = Math.sin(input.yaw) * horiz;
  const camY = Math.max(0.5, input.distance * Math.sin(input.pitch));
  const camZ = Math.cos(input.yaw) * horiz;

  // Orthonormal camera basis looking from (camX, camY, camZ) toward (0, lookY, 0)
  const [fx, fy, fz] = normalize3(-camX, lookY - camY, -camZ);

  // R = normalize(F x (0, 1, 0)) = normalize(-fz, 0, fx)
  let rx = -fz;
  let ry = 0;
  let rz = fx;
  const rLen = Math.hypot(rx, rz);
  if (rLen <= 1e-6) {
    rx = 1;
    ry = 0;
    rz = 0;
  } else {
    rx /= rLen;
    rz /= rLen;
  }

  // Up = R x F (points upward in camera space)
  const [ux, uy, uz] = cross3(rx, ry, rz, fx, fy, fz);

  const tanV = Math.tan((input.fovDeg * Math.PI) / 360);
  const tanH = tanV * Math.max(0.4, input.aspect);
  const maxRayReach = Math.max(input.distance * 1.35, 20);

  let minDx = 0;
  let maxDx = 0;
  let minDz = 0;
  let maxDz = 0;

  const corners: ReadonlyArray<[number, number]> = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];

  for (const [sx, sy] of corners) {
    const dirX = fx + rx * (sx * tanH) + ux * (sy * tanV);
    const dirY = fy + ry * (sx * tanH) + uy * (sy * tanV);
    const dirZ = fz + rz * (sx * tanH) + uz * (sy * tanV);

    // Clamp near-horizontal rays so grazing horizon corners cannot blow up
    const dy = Math.min(dirY, -0.05);
    const t = -camY / dy;
    let dx = camX + t * dirX;
    let dz = camZ + t * dirZ;

    // Cap radial reach so flat pitch angles do not yank the camera far south
    const r = Math.hypot(dx, dz);
    if (r > maxRayReach) {
      const s = maxRayReach / r;
      dx *= s;
      dz *= s;
    }

    if (dx < minDx) minDx = dx;
    if (dx > maxDx) maxDx = dx;
    if (dz < minDz) minDz = dz;
    if (dz > maxDz) maxDz = dz;
  }

  const reachWest = Math.max(0, -minDx);
  const reachEast = Math.max(0, maxDx);
  const reachNorth = Math.max(0, -minDz);
  const reachSouth = Math.max(0, maxDz);

  let minX = -halfW + reachWest;
  let maxX = halfW - reachEast;
  let minZ = -halfD + reachNorth;
  let maxZ = halfD - reachSouth;

  if (minX > maxX) {
    const cx = clampVal((minX + maxX) * 0.5, -halfW * 0.25, halfW * 0.25);
    minX = cx;
    maxX = cx;
  }
  if (minZ > maxZ) {
    const cz = clampVal((minZ + maxZ) * 0.5, -halfD * 0.25, halfD * 0.25);
    minZ = cz;
    maxZ = cz;
  }

  return { minX, maxX, minZ, maxZ };
}

export function clampCameraTarget(
  x: number,
  z: number,
  bounds: CameraPanBounds
): { x: number; z: number } {
  return {
    x: clampVal(x, bounds.minX, bounds.maxX),
    z: clampVal(z, bounds.minZ, bounds.maxZ),
  };
}
