import type { CSSProperties } from 'react'
import { roomCapacity } from '../game/online'
import type { RoomMember, RoomSnapshot } from '../game/online'

export function RoomAvatar({ avatar }: { avatar: number }) {
  return <span className="room-avatar" aria-hidden="true" style={{
    '--avatar-x': `${(avatar % 4) * 100 / 3}%`,
    '--avatar-y': `${Math.floor(avatar / 4) * 100 / 3}%`,
  } as CSSProperties} />
}

type Props = {
  room: RoomSnapshot
  available: boolean
  challenge: (id: string) => void
  kick: (member: RoomMember) => void
  toggleLock: () => void
}

export function RoomRoster({ room, available, challenge, kick, toggleLock }: Props) {
  const isOwner = room.memberId === room.ownerId
  return (
    <section id="room-roster" className="room-roster" aria-labelledby="roster-title">
      <div className="roster-heading">
        <h2 className="section-title" id="roster-title">房间成员 <small>{room.members.length}/{roomCapacity}</small></h2>
        {isOwner ? (
          <button className="outline" type="button" disabled={!available} onClick={toggleLock}>
            {room.locked ? '解锁房间' : '锁定房间'}
          </button>
        ) : room.locked ? <small>已锁房</small> : null}
      </div>
      <ul className="roster-list">
        {room.members.map((member) => {
          const self = member.id === room.memberId
          const owner = member.id === room.ownerId
          const role = member.id === room.table?.black ? '执黑' : member.id === room.table?.white ? '执白' : '观战'
          return (
            <li className="roster-member" key={member.id}>
              <RoomAvatar avatar={member.avatar} />
              <div className="roster-identity">
                <strong>{member.name}</strong>
                <small>{[self && '你', owner && '房主', role, !member.online && '离线'].filter(Boolean).join(' · ')}</small>
              </div>
              <div className="member-actions">
                {!self && member.online && room.canChallenge && !room.challenge ? (
                  <button className="outline" type="button" disabled={!available} onClick={() => challenge(member.id)}
                    aria-label={`挑战 ${member.name}`}>挑战</button>
                ) : null}
                {isOwner && !self ? (
                  <button className="outline" type="button" disabled={!available} onClick={() => kick(member)}
                    aria-label={`移出 ${member.name}`}>移出</button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
