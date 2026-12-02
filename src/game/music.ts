export const musicTracks = { off: '关闭', pine: '松风', rain: '夜雨', lantern: '纸灯' } as const
export type MusicTrack = keyof typeof musicTracks
