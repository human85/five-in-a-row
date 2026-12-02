import { expireTurn, initialMatch, otherSide, roomCapacity, turnDeadline } from '../src/game/online.ts'
import type { Challenge, Match, RoomHint, RoomMember, RoomSettings } from '../src/game/online.ts'
import { position } from '../src/game/position.ts'
import type { Stone } from '../src/game/position.ts'

type Member = Omit<RoomMember, 'online'> & { token: string; offlineSince: number | null }
type Table = { first: string; second: string; firstSide: Stone; openedRound: number }

export type Room = {
  version: 2
  ownerId: string
  members: Member[]
  locked: boolean
  challenges: Challenge[]
  table: Table | null
  aborted: boolean
  match: Match
  settings: RoomSettings
  expiresAt: number
  inviteCode: string
  hint?: { memberId: string; suggestion: RoomHint }
}

const reconnectGrace = 60_000
const staleMemberAge = 15 * 60_000
const challengeLifetime = 60_000
const names = [
  '海盐邮差', '红叶小狐', '月牙书官', '云朵牧童', '珊瑚守灯人', '紫苏药师', '苔藓旅人', '风车匠',
  '半碗小面', '提灯桃桃', '星图学徒', '麦穗面包师', '青叶骑士', '霜山向导', '蘑菇阿满', '浅滩渔翁',
  '柚子信使', '团子队长', '银铃小鹿', '晚风巡夜人', '白梨航海士', '野莓茶师', '小满裁缝', '鲸尾画师',
  '松露矿工', '芋泥馒头', '潮汐列车长', '月桂骑士', '萤火拾荒人', '蓝莓小船长', '南瓜店员', '橘子骑鲸客',
  '雨靴侦探', '流星快递员', '松塔木匠', '桥头小羊', '软糖厨师', '青团小客', '栗子抄书匠', '鸥鸣抄谱人',
]
const avatars = Array.from({ length: 16 }, (_, index) => index)

function pick<T>(items: T[]) {
  return items[crypto.getRandomValues(new Uint32Array(1))[0] % items.length]
}

export function newMember(members: Member[], token: string, now: number): Member {
  const availableNames = names.filter((name) => members.every((member) => member.name !== name))
  const availableAvatars = avatars.filter((avatar) => members.every((member) => member.avatar !== avatar))
  return {
    id: crypto.randomUUID(), token, name: pick(availableNames),
    avatar: pick(availableAvatars.length ? availableAvatars : avatars), offlineSince: now,
  }
}

export function tableSides(room: Room): Record<Stone, string> | null {
  const { table, match } = room
  if (!table) return null
  const firstSide = (match.round - table.openedRound) % 2 === 0 ? table.firstSide : otherSide(table.firstSide)
  return firstSide === 'black'
    ? { black: table.first, white: table.second }
    : { black: table.second, white: table.first }
}

export function isPlaying(room: Room, id: string) {
  return room.table?.first === id || room.table?.second === id
}

function isFinished(match: Match) {
  const { winner, draw } = position(match.moves)
  return Boolean(winner || draw || match.timedOut)
}

export function canChallenge(room: Room) {
  return !room.table || (!room.match.undo && isFinished(room.match))
}

export function clearTable(room: Room) {
  const aborted = !isFinished(room.match)
  return {
    ...room, table: null, hint: undefined, challenges: aborted ? [] : room.challenges, aborted,
    match: {
      ...room.match, deadline: null, undo: null, undoReply: null, rematch: [],
      revision: room.match.revision + 1,
    },
  } satisfies Room
}

export function removeMember(room: Room, id: string): Room {
  const current = isPlaying(room, id) ? clearTable(room) : room
  const members = current.members.filter((member) => member.id !== id)
  const successor = members.find((member) => member.offlineSince === null) ?? members[0]
  return {
    ...current, members,
    ownerId: current.ownerId === id && successor ? successor.id : current.ownerId,
    challenges: current.challenges.filter(({ from, to }) => from !== id && to !== id),
  }
}

export function makeSpace(room: Room, now: number) {
  if (room.members.length < roomCapacity) return room
  const inactive = room.members.filter(({ id, offlineSince }) => id !== room.ownerId && !isPlaying(room, id) &&
    offlineSince !== null && offlineSince + staleMemberAge <= now)
  if (!inactive.length) return room
  const oldest = inactive.reduce((oldest, member) =>
    (member.offlineSince ?? now) < (oldest.offlineSince ?? now) ? member : oldest)
  return removeMember(room, oldest.id)
}

export function createChallenge(room: Room, from: string, to: string, now: number): Room {
  if (!canChallenge(room)) throw new Error('棋桌正在使用，请等本局结束。')
  if (from === to || !room.members.some((member) => member.id === to && member.offlineSince === null)) {
    throw new Error('这位好友暂时无法接受挑战。')
  }
  if (room.challenges.some((challenge) => [from, to].includes(challenge.from) || [from, to].includes(challenge.to))) {
    throw new Error('已有挑战等待回应。')
  }
  const challenge = { id: crypto.randomUUID(), from, to, expiresAt: now + challengeLifetime }
  return { ...room, challenges: [...room.challenges, challenge] }
}

export function resolveChallenge(room: Room, memberId: string, id: string, action: 'accept' | 'decline' | 'cancel', now: number): Room {
  const challenge = room.challenges.find((entry) => entry.id === id && entry.expiresAt > now &&
    (action === 'cancel' ? entry.from === memberId : entry.to === memberId))
  if (!challenge) throw new Error('这条挑战已失效。')
  if (action !== 'accept') {
    return { ...room, challenges: room.challenges.filter((entry) => entry !== challenge) }
  }

  if (!canChallenge(room)) throw new Error('棋桌已被其他好友使用。')
  const { from, to } = challenge
  if (!room.members.some((member) => member.id === from && member.offlineSince === null)) {
    throw new Error('发起挑战的好友暂时离线。')
  }
  const first = to === room.ownerId ? to : from
  const second = first === from ? to : from
  const round = room.match.revision === 0 ? room.match.round : room.match.round + 1
  return {
    ...room, table: { first, second, firstSide: first === room.ownerId ? room.settings.hostFirst : 'black', openedRound: round },
    challenges: [], hint: undefined, aborted: false,
    match: { ...initialMatch, round, revision: room.match.revision + 1, deadline: turnDeadline(room.settings, now) },
  }
}

function offlineSeatDeadlines(room: Room) {
  return room.members.flatMap(({ id, offlineSince }) =>
    offlineSince !== null && isPlaying(room, id) ? [offlineSince + reconnectGrace] : [])
}

export function nextRoomAlarm(room: Room) {
  return Math.min(room.expiresAt, room.match.deadline ?? room.expiresAt,
    ...room.challenges.map(({ expiresAt }) => expiresAt), ...offlineSeatDeadlines(room))
}

export function settleRoom(room: Room, now: number): Room {
  const match = expireTurn(room.match, now)
  const challenges = room.challenges.filter(({ expiresAt }) => now < expiresAt)
  const updated = match !== room.match || challenges.length !== room.challenges.length
    ? { ...room, match, challenges, hint: match === room.match ? room.hint : undefined }
    : room
  // A finished table can already be challenged. Keep its result and free stale seats.
  return offlineSeatDeadlines(updated).some((deadline) => deadline <= now) ? clearTable(updated) : updated
}
