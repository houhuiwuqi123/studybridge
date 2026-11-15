<template>
    <n-form-item label="地点">
        <div class="geo">
            <n-input v-model:value="model.place" :maxlength="30" placeholder="地点名，如：咸阳、雅典（希腊）" />
            <div class="row">
                <n-input-number v-model:value="model.lon" clearable :min="-180" :max="180" :precision="2" :show-button="false" placeholder="经度" />
                <n-input-number v-model:value="model.lat" clearable :min="-90" :max="90" :precision="2" :show-button="false" placeholder="纬度" />
            </div>
            <n-input v-model:value="routeText" placeholder="路线（可选）：经度,纬度; 经度,纬度; …  如 108.94,34.34; 94.66,40.14" />
            <span class="tip">经纬度用来在“历史地图”上标出位置（东经、北纬为正，西经、南纬为负）。神话或没有确切地点可留空；有行程的（如出使、航海）填路线会画成虚线。</span>
        </div>
    </n-form-item>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { GeoInfo } from '@/api/story';

const model = defineModel<GeoInfo>({ required: true });

/** 路线在表单里写成 “lon,lat; lon,lat” 方便手填 */
const routeText = computed({
    get: () => (model.value.route ?? []).map(([a, b]) => `${a},${b}`).join('; '),
    set: (v: string) => {
        model.value.route = v
            .split(/[;；\n]/)
            .map((p) => p.split(/[,，\s]+/).filter(Boolean).map(Number))
            .filter((p) => p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90) as [number, number][];
    },
});
</script>

<style scoped>
.geo {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
}
.row {
    display: flex;
    gap: 8px;
}
.tip {
    font-size: 12px;
    color: var(--sb-text-3);
    line-height: 1.5;
}
</style>
