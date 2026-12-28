import {registerMiniapp} from "@mentra/miniapp/background"
import "../shared/channels"
import {Assistant} from "./Assistant"

registerMiniapp((session) => {
  new Assistant(session).start()
})
