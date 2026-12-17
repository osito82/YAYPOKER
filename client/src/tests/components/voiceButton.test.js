import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import ActionButtonsRow from '../../components/actionBar/ActionButtonsRow.vue'
import en from '../../locales/en.json'

// Spectators cannot talk (the server drops their voice): the mic is disabled
// and never starts recording. Seated players keep a working mic.
vi.mock('../../store/pokerStore', () => ({
  usePokerStore: vi.fn(() => ({ blindsIncreasedFlag: false })),
}))
vi.mock('../../store/responsiveStore', () => ({
  useResponsiveStore: vi.fn(() => ({ templateSuffix: 'TemplateLarge' })),
}))
vi.mock('../../store/soundStore', () => ({
  useSoundStore: vi.fn(() => ({ isMuted: false, toggleMute: vi.fn() })),
}))

const t = (path) => path.split('.').reduce((o, k) => o?.[k], en) ?? path

const mountWith = (canTalk) => {
  const voice = { isRecording: ref(false), canTalk, startRecording: vi.fn(), stopRecording: vi.fn() }
  const wrapper = mount(ActionButtonsRow, {
    props: { isMyTurn: false, options: [] },
    global: { mocks: { $t: t }, provide: { voice } },
  })
  return { wrapper, voice, mic: wrapper.find('#hud-voice-button-TemplateLarge') }
}

describe('voice button', () => {
  it('spectator: the mic is disabled, explains why and never records', async () => {
    const { mic, voice } = mountWith(false)
    expect(mic.attributes('disabled')).toBeDefined()
    expect(mic.attributes('title')).toBe(en.game.voice_spectator)
    await mic.trigger('mousedown')
    await mic.trigger('touchstart')
    expect(voice.startRecording).not.toHaveBeenCalled()
  })

  it('seated player: the mic records while held', async () => {
    const { mic, voice } = mountWith(true)
    expect(mic.attributes('disabled')).toBeUndefined()
    expect(mic.attributes('title')).toBe(en.game.voice_label)
    await mic.trigger('mousedown')
    expect(voice.startRecording).toHaveBeenCalledTimes(1)
    await mic.trigger('mouseup')
    expect(voice.stopRecording).toHaveBeenCalledTimes(1)
  })
})
