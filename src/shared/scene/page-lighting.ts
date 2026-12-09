import {
    DirectionalLight,
    Group,
    HemisphereLight,
    Light,
    Mesh,
    MeshBasicMaterial,
    PMREMGenerator,
    type Scene,
    type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { LightingPreset } from '../contracts/enums.schema';

/** Same page-space rig in Studio and Viewer. Presets change tint only. */
export const PAGE_LIGHTING_COLORS: Readonly<Record<LightingPreset, number>> = Object.freeze({
    neutral: 0xffffff,
    warm: 0xffe2bc,
    cool: 0xdceaff,
});

export function createPageLighting(preset: LightingPreset = 'neutral') {
    const group = new Group();
    group.name = 'page-lighting';
    const fill = new HemisphereLight(0xffffff, 0x57665c, 2.2);
    fill.name = 'page-lighting-fill';
    const key = new DirectionalLight(0xffffff, 2.5);
    key.name = 'page-lighting-key';
    key.position.set(2, 3, 4);
    group.add(fill, key, key.target);
    function setPreset(value: LightingPreset) {
        key.color.setHex(PAGE_LIGHTING_COLORS[value]);
    }
    setPreset(preset);
    return { group, fill, key, setPreset };
}

/**
 * Gắn bản đồ môi trường (IBL) nhẹ dựa trên RoomEnvironment để các vật liệu PBR kim loại
 * (`metallic > 0`) phản chiếu ánh sáng tự nhiên thay vì bị đen, mà không làm cháy sáng vật liệu mờ.
 */
export function attachStudioEnvironment(
    renderer: WebGLRenderer,
    scene: Scene,
    intensity = 0.25,
): () => void {
    try {
        const pmrem = new PMREMGenerator(renderer);
        const envScene = new RoomEnvironment(renderer);
        envScene.traverse((obj) => {
            if (obj instanceof Light) obj.intensity *= intensity;
            if (obj instanceof Mesh && obj.material instanceof MeshBasicMaterial) {
                obj.material.color.multiplyScalar(intensity);
            }
        });
        const target = pmrem.fromScene(envScene, 0.04);
        scene.environment = target.texture;
        envScene.dispose();
        pmrem.dispose();
        return () => {
            if (scene.environment === target.texture) scene.environment = null;
            target.dispose();
        };
    } catch {
        return () => {};
    }
}
