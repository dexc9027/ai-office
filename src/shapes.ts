import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Every separate mesh costs a drawing command per frame, so shapes that never move
 * on their own are painted and merged into one. They all share this material.
 */
export const PAINTED = new THREE.MeshLambertMaterial({ vertexColors: true });

/** Gives a shape its color and place, ready to be merged. */
export function paint(geometry: THREE.BufferGeometry, color: number, place?: THREE.Matrix4): THREE.BufferGeometry {
  geometry.deleteAttribute("uv");
  const shape = geometry.index ? geometry : mergeVertices(geometry);
  if (place) shape.applyMatrix4(place);
  const { r, g, b } = new THREE.Color(color);
  const { count } = shape.getAttribute("position");
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  shape.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return shape;
}

export function merged(shapes: THREE.BufferGeometry[], material: THREE.Material = PAINTED): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeGeometries(shapes), material);
  for (const shape of shapes) shape.dispose();
  return mesh;
}
