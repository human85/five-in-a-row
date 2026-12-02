import { createFileRoute, notFound } from '@tanstack/react-router'
import { OnlineRoom } from '../components/OnlineRoom'
import { roomIdPattern } from '../game/online'

export const Route = createFileRoute('/online_/$roomId')({
  beforeLoad: ({ params }) => {
    if (!roomIdPattern.test(params.roomId)) throw notFound()
  },
  component: RoomPage,
})

function RoomPage() {
  const { roomId } = Route.useParams()
  return <OnlineRoom key={roomId} roomId={roomId} />
}
