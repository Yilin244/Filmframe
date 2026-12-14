// Every child CLI in the end-to-end suite runs with outbound Node sockets disabled.
import net from 'node:net'
const deny=()=>{process.exitCode=90;throw Error('测试检测到运行期网络请求')}
net.Socket.prototype.connect=deny
globalThis.fetch=deny
