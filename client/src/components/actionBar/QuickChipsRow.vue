<template>
  <div
    v-if="showChips"
    :id="'hud-quick-chips-row-' + templateSuffix"
    :class="[
      'flex mt-1 transition-all duration-300',
      isVertical
        ? 'flex-col gap-3 min-w-[120px] lg:min-w-[160px]'
        : 'flex-row items-center gap-2',
    ]"
  >
    <div
      :id="`hud-quick-chips-list-container-${templateSuffix}`"
      :class="[
        'flex gap-2 lg:gap-3',
        isVertical
          ? 'flex-wrap justify-center'
          : 'flex-1 overflow-x-auto no-scrollbar py-1',
      ]"
    >
      <Chip
        v-for="chip in chips"
        :key="chip.value"
        :id="`hud-quick-chip-item-${chip.value}-${templateSuffix}`"
        :value="chip.label"
        :color="chip.color"
        :textColor="chip.text"
        :border="chip.border"
        :size="chipResponsiveSize"
        :disabled="chip.disabled || isSliderDisabled || isSittingOut"
        @click="addChip(chip.value)"
      />
    </div>
    <!-- MIN + ALL-IN + SITOUT comparten la misma fila -->
    <div :class="['flex gap-2', isVertical ? 'w-full' : '']">
      <button
        @click="clearBet"
        :disabled="!isMyTurn || isSliderDisabled || isSittingOut"
        :id="'hud-clear-bet-button-' + templateSuffix"
        :class="[
          'flex-1 bg-white/5 border border-white/10 text-gray-400 text-[10px] font-black uppercase rounded-lg hover:bg-white/10 active:scale-95 transition-all disabled:opacity-20 disabled:pointer-events-none',
          isVertical ? 'py-2' : 'h-8 lg:h-11 px-3',
        ]"
      >
        {{ $t('game.min') }}
      </button>
      <button
        @click="onAllInClick"
        @blur="disarm"
        @keydown.esc="disarm"
        :disabled="!isMyTurn || isSliderDisabled || isSittingOut || !canAllIn"
        :aria-pressed="armed ? 'true' : 'false'"
        :id="'hud-allin-button-' + templateSuffix"
        :class="[
          'flex-1 font-black uppercase rounded-lg active:scale-95 transition-all disabled:opacity-20 disabled:pointer-events-none',
          isVertical ? 'py-2 text-[10px]' : 'h-8 lg:h-11 px-2 text-[9px]',
          armed
            ? 'bg-red-600 border border-red-400 text-white animate-pulse'
            : betAmount >= maxBet && maxBet > 0
            ? 'bg-red-500/20 border border-red-500/40 text-red-400'
            : 'bg-white/5 border border-white/10 text-amber-400',
        ]"
        :title="$t('game.allin_tooltip')"
      >
        {{
          armed
            ? $t('game.confirm_all_in', { amount: maxBet })
            : $t('game.all_in')
        }}
      </button>
      <button
        @click="$emit('toggleSitOut')"
        :id="'hud-sitout-button-' + templateSuffix"
        :class="[
          'flex-1 font-black uppercase rounded-lg active:scale-95 transition-all',
          isVertical ? 'py-2 text-[10px]' : 'h-8 lg:h-11 px-2 text-[9px]',
          isSittingOut
            ? 'bg-red-600 border border-red-500 text-white hover:bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)] font-bold'
            : 'bg-white/5 border border-white/10 text-gray-400 hover:bg-white/10',
        ]"
      >
        {{ isSittingOut ? $t('game.sit_in') : $t('game.sit_out') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { ref, watch, onBeforeUnmount } from 'vue'
import Chip from '../Chip.vue'

const props = defineProps({
  showChips: Boolean,
  templateSuffix: String,
  chips: Array,
  chipResponsiveSize: String,
  isMyTurn: Boolean,
  isSliderDisabled: Boolean,
  isVertical: Boolean,
  betAmount: { type: Number, default: 0 },
  maxBet: { type: Number, default: 0 },
  isSittingOut: Boolean,
  canAllIn: { type: Boolean, default: true },
})

const emit = defineEmits(['addChip', 'clearBet', 'allIn', 'toggleSitOut'])

// All-In needs two presses (GAM-004 R-08): the first arms the button for a
// few seconds, the second sends it. Blur, Esc, timeout or losing the turn
// disarm it.
const ARM_MS = 4000
const armed = ref(false)
let armTimer = null
const disarm = () => {
  armed.value = false
  if (armTimer) clearTimeout(armTimer)
  armTimer = null
}
const onAllInClick = () => {
  if (!armed.value) {
    armed.value = true
    armTimer = setTimeout(disarm, ARM_MS)
    return
  }
  disarm()
  emit('allIn')
}
watch(
  () => props.isMyTurn,
  (mine) => {
    if (!mine) disarm()
  },
)
onBeforeUnmount(disarm)

const addChip = (value) => emit('addChip', value)
const clearBet = () => emit('clearBet')
</script>
