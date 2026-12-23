/** From arrays of numbers to things that can be drawn. */

import { Constants } from "@babylonjs/core/Engines/constants.js";
import type { Scene } from "@babylonjs/core/scene.js";
import { Material } from "@babylonjs/core/Materials/material.js";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial.js";
import type { Vector3 } from "@babylonjs/core/Maths/math.vector.js";
import { Mesh } from "@babylonjs/core/Meshes/mesh.js";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData.js";

export interface Program {
  vertex: string;
  fragment: string;
  attributes: string[];
  uniforms: string[];
}
type Data = Record<string, [values: Float32Array, each: number]>;
export interface Piece {
  mesh: Mesh;
  paint: ShaderMaterial;
}

/** What every program may ask for, besides its own. */
const SHARED = ["viewProjection", "eye", "ink", "power", "now"];

export function piece(scene: Scene, name: string, program: Program, data: Data, options: {
  faces?: number[];
  order?: number;
  solid?: boolean;
  textures?: string[];
} = {}): Piece {
  const { faces, order = 0, solid = false, textures = [] } = options;
  const paint = new ShaderMaterial(name, scene, {
    vertexSource: `precision highp float;${program.vertex}`,
    fragmentSource: `precision highp float;${program.fragment}`,
  }, {
    attributes: program.attributes,
    uniforms: [...SHARED, ...program.uniforms],
    samplers: textures,
    needAlphaBlending: !solid,
  });
  paint.backFaceCulling = false;
  paint.disableDepthWrite = !solid;
  if (!faces) paint.fillMode = Material.PointListDrawMode;
  const mesh = new Mesh(name, scene), shape = new VertexData();
  shape.positions = data.position[0];
  shape.indices = faces ?? Uint32Array.from({ length: data.position[0].length / 3 }, (_, i) => i);
  shape.applyToMesh(mesh);
  for (const [key, [values, each]] of Object.entries(data)) {
    if (key !== "position") mesh.setVerticesData(key, values, true, each);
  }
  mesh.material = paint;
  mesh.alphaIndex = order;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.isPickable = false;
  return { mesh, paint };
}

/** Light adds up at night. By day it is ink on paper. */
export const blend = ({ paint }: Piece, ink: number) =>
  paint.alphaMode = ink ? Constants.ALPHA_COMBINE : Constants.ALPHA_ADD;

export function sphere(across: number, down: number): { position: Float32Array; faces: number[] } {
  const position: number[] = [], faces: number[] = [];
  for (let j = 0; j <= down; j++) {
    for (let i = 0; i <= across; i++) {
      const dec = (.5 - j / down) * Math.PI, ra = i / across * 2 * Math.PI;
      position.push(Math.cos(dec) * Math.cos(ra), Math.sin(dec), Math.cos(dec) * Math.sin(ra));
      if (j === down || i === across) continue;
      const k = j * (across + 1) + i;
      faces.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1);
    }
  }
  return { position: Float32Array.from(position), faces };
}

/** The lines as ribbons: `who` is of which figure each one is. */
export function ribbons(all: [from: Vector3, near: number, to: Vector3, far: number, who: number][]) {
  const position: number[] = [],
    to: number[] = [],
    dist: number[] = [],
    side: number[] = [],
    who: number[] = [];
  const faces: number[] = [];
  all.forEach(([a, near, b, far, owner], i) => {
    for (const [end, edge] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
      position.push(a.x, a.y, a.z);
      to.push(b.x, b.y, b.z);
      dist.push(near, far);
      side.push(end, edge);
      who.push(owner);
    }
    faces.push(...[0, 1, 2, 2, 1, 3].map((k) => i * 4 + k));
  });
  const data: Data = {
    position: [Float32Array.from(position), 3],
    to: [Float32Array.from(to), 3],
    dist: [Float32Array.from(dist), 2],
    side: [Float32Array.from(side), 2],
    who: [Float32Array.from(who), 1],
  };
  return { data, faces };
}
