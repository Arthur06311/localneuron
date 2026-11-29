import {Updates} from './updates.js';
import {Music} from './music.js';
import {Editor} from './editor.js';
import {ComputerControl} from './computer-control.js';
import {Connections} from './connections.js';
import {McpServers} from './mcp-servers.js';
import { ExperienceJobs } from './experience-jobs.js';
import { Experience, botTemplates } from './experience.js';
import { Crews, registerCrewRoutes } from './crews.js';
import { CrewTalk } from './crew-talk.js';
import { crewRemoteComplete } from './crew-remote.js';
import { CrewSecrets } from './crew-secrets.js';
import { crewCandidates, crewMachine } from './crew-models.js';
import { recommendations, hardware } from './recommendations.js';
import { MediaDownloads } from './media-downloads.js';
import { Subscription, subscriptionConfig, ProRequired, requiredFeature } from './subscription.js';
import { optimizationSchema, optimizeContext } from './optimization.js';
import { prepareAttachment, attachmentSchema } from "./chat-context.js";
import { ProMedia } from './pro-media.js';
import { Pro } from './pro.js';
import { HFAccount } from './hf-access.js';
import { searchHF,hfVersions,HF_BRANDS } from './huggingface.js';
import { AuxRuntime } from './aux-runtime.js';
import { LocalRuntime } from './runtime.js';
import { Toolbox,accessSchema } from './agent-tools.js';
import { agentReply } from './agent.js';
import { complete } from './inference.js';
import Fastify from 'fastify';
import rateLimit from '@fastify/rate-limit';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, statfsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Gateway } from './gateway.js';
import { optionsSchema } from './inference.js';
import { memoryStatus } from './model.js';
import { totalmem, tmpdir } from 'node:os';
import { Chats } from './chat.js';
import { Core } from './core.js';
import { adoptDeviceVault, openCoreWithSecret } from './vault-device.js';
import { abortVaultMigration, commitVaultMigration, discardUnkeyedMigration, migrationPath, prepareVaultMigration, resumeVaultMigration } from './vault-migration.js';
import { beginFreshDeviceSpace, importLegacyVault, listLegacyBackups, vaultAccepts } from './vault-fresh.js';
import { exportSpace } from './space-archive.js';
import { ServerMode } from './server-mode.js';
import { ServerGateway } from './server-gateway.js';
import { localModels } from './model.js';
import { libraryRevision } from './library-progress.js';
import { ModelLibrary } from './model-library.js';
import { acquireProcessLock } from './lock.js';
import { listenWithFallback, preferredPort } from './local-port.js';
import { redactSensitive } from './redact-log.js';
import { startupMessage } from './startup-errors.js';
import { verifyPackage } from '../scripts/protocol.mjs';
import { z } from 'zod';

const { legacyEnv } = createRequire(import.meta.url)('../../desktop/env.cjs') as { legacyEnv: (suffix: string) => string | undefined };
const { isLoopbackPeer } = createRequire(import.meta.url)('../../desktop/public-url.cjs') as { isLoopbackPeer: (ip: string) => boolean };
const { APP_CSP, PERMISSIONS_POLICY } = createRequire(import.meta.url)('../../desktop/content-security.cjs') as { APP_CSP: string; PERMISSIONS_POLICY: string };
const { createSecret, hasKey, loadKey, removeKey, removeLegacyAccess, storeKey } = createRequire(import.meta.url)('../../desktop/vault-key.cjs') as {
  createSecret: () => string;
  hasKey: (directory: string) => boolean;
  loadKey: (input: { directory: string; safeStorage: null }) => string | null;
  removeKey: (directory: string) => void;
  removeLegacyAccess: (directory: string) => void;
  storeKey: (input: { directory: string; secret: string; safeStorage: null; warn?: (message: string) => void }) => string;
};

const equal = (a: string, b: string) => { if (!a || !b) return false; const left = Buffer.from(a), right = Buffer.from(b); return left.length === right.length && timingSafeEqual(left, right); };
export const LOCAL_REQUESTS_PER_MINUTE = 1200;
export function otherAiBlocksQuantize(input: { chats: boolean; api: boolean; apiBusy: boolean; aux: boolean; pro: boolean; jobs: number; music: boolean; editor: boolean; media: boolean }) {
  if (input.chats || input.api || input.apiBusy || input.aux || input.pro || input.jobs > 0 || input.music || input.editor || input.media) return 'Aguarde a conversa, a Minha API ou a outra IA terminar antes de quantizar.';
  return '';
}
export function quantizationBlocksRequest(running: boolean, method: string, url: string) {
  if (!running || method !== 'POST') return false;
  return /^\/v1\/(?:chats\/[^/]+\/send|sharing\/start|music\/(?:install|start|generate)|editor\/(?:plan|apply)|pro\/jobs|pro\/media\/(?:speak|inpaint)|local-engines\/(?:generate|transcribe)|tasks\/[^/]+\/start)$/.test(url.split('?')[0]);
}
export function localRateLimitError() {
  const error = new Error('Muitas consultas num curto intervalo. Aguarde e tente novamente.') as Error & { statusCode?: number };
  error.statusCode = 429;
  return error;
}
export async function createApp(core: Core, token = randomBytes(32).toString('hex'), initialOrigin = 'http://127.0.0.1:4317', runtime = new LocalRuntime(core.directory,core.root), planConfig = subscriptionConfig(core.root), deviceNonce = '') {
  let origin = initialOrigin;
  const app = Fastify({ logger: false, bodyLimit: 2 * 1024 * 1024, trustProxy: false, ajv: { customOptions: { removeAdditional: false } } });
  await app.register(rateLimit, { global: true, max: LOCAL_REQUESTS_PER_MINUTE, timeWindow: '1 minute', errorResponseBuilder: () => localRateLimitError() });
  const serverMode = new ServerMode(core.directory);
  const serverGateway = new ServerGateway(core.directory, core.vault, fetch, () => runtime.exo.config.endpoint, () => runtime.exo.installer.running, () => serverMode.snapshot().role);
  const subscription=new Subscription(core.directory,planConfig);
  const aux=new AuxRuntime(core.directory,core.root);
  const proMedia=new ProMedia(core.directory,core.root);
  const toolbox=new Toolbox(core.directory);
  const computerControl=new ComputerControl();toolbox.computerControl=computerControl;
  const connections=new Connections(core.directory,core.vault,()=>origin);toolbox.connections=connections;
  const mcpServers=new McpServers(core.directory);toolbox.mcpServers=mcpServers;
  const hfAccount=new HFAccount(core.directory,core.vault);
  const mediaDownloads=new MediaDownloads(core.directory,()=>hfAccount.token());
  const library = new ModelLibrary(core.directory, (type, data) => core.store.tx((state, entries) => { if (!state || core.vault.locked) throw new Error('Cofre bloqueado'); core.append(state, entries, type, data); }),undefined,runtime,()=>hfAccount.token());
  const experience=new Experience(core);
  const crews=new Crews(core.store.db, new CrewSecrets(core.directory, core.vault), experience, () => crewCandidates(library.catalog, model => library.access.get(model), runtime.inventory()), () => crewMachine(core.directory));
  const updates=new Updates(core.directory,JSON.parse(readFileSync(join(core.root,'package.json'),'utf8')).version);
  const personality=async()=>Boolean((await experience.snapshot()).personality);
  const music=new Music(core.directory,core.root);
  const editor=new Editor(core.root,async(key,prompt,signal)=>exclusive(async()=>{if(library.quantizer.running)throw Error('Aguarde a quantização terminar ou cancele-a.');if(core.vault.locked||chats.busy||aux.busy||pro.busy||gateway.status().enabled||experienceJobs.busy||music.running||music.busy)throw Error('Aguarde a IA atual e desligue o motor de música antes de preparar a edição.');const m=await library.load(key,8192);const result=await complete(m.instance_id,[{role:'user',content:prompt}],optionsSchema.parse({context:8192,max_tokens:3000,temperature:.2,reasoning:'off'}),signal,()=>{},runtime.backend(m.instance_id));return result.text;}));
  const chats = new Chats(core,agentReply(runtime,toolbox,personality),async()=>(await library.snapshot()).installed);
  if (!core.vault.locked) await chats.recover();
  let operationBusy=false;
  let crewTalk: CrewTalk | undefined;
  let experienceJobs:ExperienceJobs;
  let pro:Pro;

  const gateway=new Gateway(core.directory,()=>!library.quantizer.running&&!music.busy&&!music.running&&!editor.busy&&!core.vault.locked&&!chats.busy&&!core.jobs.size&&!operationBusy&&!aux.busy&&!proMedia.busy&&!pro?.busy&&!experienceJobs?.busy&&!crewTalk?.busy,(model,messages,options,signal,delta)=>complete(model,messages,options,signal,delta,runtime.backend(model)),4320,core.root,()=>subscription.active);
  pro=new Pro(core.directory,{models:async()=>(await library.snapshot()).installed,canRun:()=>!library.quantizer.running&&!music.busy&&!music.running&&!editor.busy&&!experienceJobs?.busy&&subscription.active&&!core.vault.locked&&!operationBusy&&!chats.busy&&!gateway.busy&&!aux.busy&&!proMedia.busy&&!core.jobs.size&&!library.busy,run:async(key,messages,options,signal,delta)=>exclusive(async()=>{signal.throwIfAborted();if(library.quantizer.running)throw Error('Aguarde a quantização terminar ou cancele-a.');if(core.vault.locked||chats.busy||gateway.busy||aux.busy)throw Error('Aguarde o motor atual.');if(gateway.status().enabled&&gateway.status().local_model!==key)throw Error('Desligue Minha API antes de executar outra IA no Pro.');subscription.require('jobs');const model=await library.load(key,options.context);signal.throwIfAborted();const result=await agentReply(runtime,toolbox,personality)(model.instance_id,messages.filter(m=>m.role==='user'||m.role==='assistant').map((m,i)=>({id:String(i),role:m.role as 'user'|'assistant',content:m.content,at:Date.now(),status:'complete' as const})),signal,delta,{...options,system:messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')||options.system},{chatId:'pro-job',access:{enabled:false},activity:()=>{}});return typeof result==='string'?result:result.text;})});
  experienceJobs=new ExperienceJobs(experience,async(key,prompt,options,signal,delta,bot)=>exclusive(async()=>{signal.throwIfAborted();if(core.vault.locked)throw Error('Cofre bloqueado');const model=await library.load(key,options.context);signal.throwIfAborted();return agentReply(runtime,toolbox,personality)(model.instance_id,[{id:'experience',role:'user',content:prompt,at:Date.now(),status:'complete'}],signal,delta,options,{chatId:'experience',privateContext:false,access:{enabled:false},activity:()=>{}});}),()=>!music.busy&&!music.running&&!editor.busy&&!core.vault.locked&&!operationBusy&&!chats.busy&&!pro.busy&&!gateway.status().enabled&&!gateway.busy&&!aux.busy&&!proMedia.busy&&!core.jobs.size&&!library.busy,core.directory);
  let modelGate = Promise.resolve();
  function exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = modelGate.then(async()=>{operationBusy=true;try{return await operation();}finally{operationBusy=false;}}); modelGate = result.then(() => {}, () => {}); return result;
  }
  app.addHook('preClose',async()=>{await editor.close();await music.stop();await computerControl.stop();await connections.close();await experienceJobs.stop();await mediaDownloads.pause();await pro.close();await proMedia.close();await aux.close();});
  app.addHook('onClose', async () => { await exclusive(async () => { serverMode.disable(); await serverGateway.stop(); await aux.close(); await gateway.stop(); await chats.close(); await library.stop(); await runtime.exo.restrictLan(); }); });
  const staticFiles: Record<string, [string,string]> = { '/i18n.js':['i18n.js','application/javascript'], '/i18n/pt-BR.js':['i18n/pt-BR.js','application/javascript'], '/i18n/en.js':['i18n/en.js','application/javascript'], '/command-palette.js':['command-palette.js','application/javascript'], '/ux.js':['ux.js','application/javascript'], '/ux.css':['ux.css','text/css'], '/creative.js':['creative.js','application/javascript'], '/creative.css':['creative.css','text/css'], '/experience.js':['experience.js','application/javascript'], '/experience.css':['experience.css','text/css'], '/crews.js':['crews.js','application/javascript'], '/crews.css':['crews.css','text/css'], '/equipes.js':['equipes.js','application/javascript'], '/equipes.css':['equipes.css','text/css'], '/crew-mascots.js':['crew-mascots.js','application/javascript'], '/photo.js':['photo.js','application/javascript'], '/exo.js':['exo.js','application/javascript'], '/exo.css':['exo.css','text/css'], '/server-mode.js':['server-mode.js','application/javascript'], '/server-mode.css':['server-mode.css','text/css'], '/app-icon.png':['app-icon.png','image/png'], '/polish.css':['polish.css','text/css'], '/mascot.png':['mascot.png','image/png'], '/mascot-thinking.png':['mascot-thinking.png','image/png'], '/mascot-success.png':['mascot-success.png','image/png'], '/mascot-attention.png':['mascot-attention.png','image/png'], '/mascot.js':['mascot.js','application/javascript'], '/mascot.css':['mascot.css','text/css'], '/premium-experience.js':['premium-experience.js','application/javascript'], '/premium-experience.css':['premium-experience.css','text/css'], '/pro-center.js':['pro-center.js','application/javascript'], '/model-icons.js':['model-icons.js','application/javascript'], '/model-identities.js':['model-identities.js','application/javascript'], '/media-library.js':['media-library.js','application/javascript'], '/model-filters.js':['model-filters.js','application/javascript'], '/subscription.js':['subscription.js','application/javascript'], '/subscription.css':['subscription.css','text/css'], "/chat-assist.js":["chat-assist.js","application/javascript"], "/chat-assist.css":["chat-assist.css","text/css"], '/studio-pro.js':['studio-pro.js','application/javascript'], '/narration-sample.js':['narration-sample.js','application/javascript'], '/pro.js':['pro.js','application/javascript'], '/pro.css':['pro.css','text/css'], '/': ['index.html','text/html; charset=utf-8'], '/library-progress.js':['library-progress.js','application/javascript'], '/first-model.js':['first-model.js','application/javascript'], '/app.js': ['app.js','application/javascript'], '/chat.js': ['chat.js','application/javascript'], '/chat-shortcut.js':['chat-shortcut.js','application/javascript'], '/chat-edit.js':['chat-edit.js','application/javascript'], '/mcp-servers.js':['mcp-servers.js','application/javascript'], '/chat-drop.js':['chat-drop.js','application/javascript'], '/chat-list.js':['chat-list.js','application/javascript'], '/chat-model-label.js':['chat-model-label.js','application/javascript'], '/chat-offline-line.js':['chat-offline-line.js','application/javascript'], '/chat-title.js':['chat-title.js','application/javascript'], '/chat-no-model.js':['chat-no-model.js','application/javascript'], '/chat-input-hint.js':['chat-input-hint.js','application/javascript'], '/chat-jump.js':['chat-jump.js','application/javascript'], '/guest-start.js':['guest-start.js','application/javascript'], '/styles.css': ['styles.css','text/css'], '/reply-speed.js':['reply-speed.js','application/javascript'], '/sharing.js':['sharing.js','application/javascript'], '/starter-model.js':['starter-model.js','application/javascript'], '/network-notice.js':['network-notice.js','application/javascript'], '/theme.css':['theme.css','text/css'], '/workspace.css':['workspace.css','text/css'], '/professional.css':['professional.css','text/css'], '/icons.js':['icons.js','application/javascript'], '/voice.js':['voice.js','application/javascript'], '/audio-worklet.js':['audio-worklet.js','application/javascript'], '/studio.js':['studio.js','application/javascript'], '/studio-project.js':['studio-project.js','application/javascript'], '/studio-renderer.js':['studio-renderer.js','application/javascript'], '/studio.css':['studio.css','text/css'], '/hub.js':['hub.js','application/javascript'], '/vendor/marked.js':['../node_modules/marked/lib/marked.esm.js','application/javascript'], '/vendor/purify.js':['../node_modules/dompurify/dist/purify.es.mjs','application/javascript'], '/navigation.css':['navigation.css','text/css'], '/a11y-visual.css':['a11y-visual.css','text/css'], '/tokens.css':['tokens.css','text/css'], '/design-system.css':['design-system.css','text/css'] };
  const iconDirectory=join(core.root,'public/model-icons');if(existsSync(iconDirectory))for(const file of readdirSync(iconDirectory)){if(/^[a-f0-9]{24}\.(png|jpg|webp)$/.test(file))staticFiles['/model-icons/'+file]=['model-icons/'+file,file.endsWith('.jpg')?'image/jpeg':file.endsWith('.png')?'image/png':'image/webp'];}
  const markDirectory=join(core.root,'public/mascotes');if(existsSync(markDirectory))for(const file of readdirSync(markDirectory)){if(/^[a-z]+-[a-z]+\.svg$/.test(file))staticFiles['/mascotes/'+file]=['mascotes/'+file,'image/svg+xml'];}
  let failedUnlocks = 0, retryAt = 0;
  app.addHook('onRequest', async (request, reply) => {
    if (!isLoopbackPeer(request.ip)) return reply.code(403).send({ error: 'Acesso local recusado.' });
    reply.header('X-Content-Type-Options','nosniff').header('Referrer-Policy','no-referrer').header('Cache-Control','no-store');
    reply.header('X-Frame-Options','DENY').header('Cross-Origin-Resource-Policy','same-origin').header('Cross-Origin-Opener-Policy','same-origin');
    reply.header('Permissions-Policy', PERMISSIONS_POLICY);
    reply.header('Content-Security-Policy', APP_CSP);
    if (request.headers.host !== new URL(origin).host) return reply.code(403).send({ error: 'Host recusado' });
    const oauthCallback=request.method==='GET'&&request.url.startsWith('/v1/connections/oauth/callback?');
    if(oauthCallback)return;
    if (request.headers.origin && request.headers.origin !== origin) return reply.code(403).send({ error: 'Origem recusada' });
    if (request.headers['sec-fetch-site'] === 'cross-site') return reply.code(403).send({ error: 'Origem externa recusada' });
    if (staticFiles[request.url.split('?')[0]] && request.method === 'GET') return;
    const bearer = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
    const cookie = request.headers.cookie?.split('; ').find(v => v.startsWith('colmeia='))?.slice(8) ?? '';
    if (!equal(bearer, token) && !equal(cookie, token)) return reply.code(401).send({ error: 'Abra a aplicação pelo iniciador local para autenticar esta sessão.' });
    if((music.busy||music.running||editor.busy)&&request.method==='POST'&&/^\/v1\/(experience\/bots\/.*\/run|chats\/.*\/send|model-library\/(load|unload|engine|import-mlx)|sharing\/start|tasks\/.*\/start|pro\/(jobs|media\/.*)|local-engines\/(generate|transcribe)|experience\/(room|benchmark))$/.test(request.url))return reply.code(409).send({error:'Pare o motor de música ou aguarde o Editor antes de iniciar outra IA.'});
    if(experienceJobs.busy&&request.method!=='GET'&&!/^\/v1\/(experience\/(room|benchmark)\/stop|assistant\/approve|lock)$/.test(request.url))return reply.code(409).send({error:'Pare o teste ou a reunião antes de iniciar outra operação.'});
    if(pro.busy&&request.method==='POST'&&/^\/v1\/(experience\/bots\/.*\/run|chats\/.*\/send|model-library\/(load|unload|engine|import-mlx)|sharing\/start|tasks\/.*\/start|local-engines\/(generate|transcribe))$/.test(request.url))return reply.code(409).send({error:'Aguarde a tarefa Pro ou cancele-a na fila.'});
    if((aux.busy||proMedia.busy)&&request.method==='POST'&&/\/chats\/[^/]+\/send$/.test(request.url))return reply.code(409).send({error:'Aguarde o motor de voz ou imagem.'});
    if(quantizationBlocksRequest(library.quantizer.running,request.method,request.url))return reply.code(409).send({error:'Aguarde a quantização terminar ou cancele-a.'});
    if (!['/v1/status','/v1/setup','/v1/unlock','/v1/session','/v1/vault/migrate','/v1/vault/skip-legacy','/v1/vault/device-open','/v1/vault/device-migrate','/v1/vault/device-commit','/v1/vault/device-abort','/v1/vault/device-fresh'].includes(request.url.split('?')[0]) && core.vault.locked) return reply.code(423).send({ error: 'Desbloqueie o cofre para continuar.' });
  });
  app.addHook('preHandler',async(request)=>{const feature=requiredFeature(request.method,request.routeOptions.url||request.url.split('?')[0],request.body);if(feature)subscription.require(feature);});
  app.setErrorHandler((error, _request, reply) => {
    if(error instanceof ProRequired)return reply.code(402).send({error:error.message,code:'pro_required',feature:error.feature});
    const statusCode = (error as { statusCode?: number }).statusCode;
    if (statusCode === 429) {
      const message = (error as { message?: string }).message || '';
      const errorText = message && !message.startsWith('Rate limit exceeded') ? message : 'Muitas consultas num curto intervalo. Aguarde e tente novamente.';
      return reply.code(429).send({ error: errorText });
    }
    if (statusCode === 409) return reply.code(409).send({ error: (error as Error).message });
    const err = error as Error;
    const message = redactSensitive(err instanceof z.ZodError ? 'Dados inválidos: ' + err.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') : err.message);
    const conflict = /Conflito|Versão mudou|Idempotency-Key reutilizada|imutável/.test(message);
    reply.code(conflict ? 409 : 400).send({ error: message });
  });
  for (const [route, [file,type]] of Object.entries(staticFiles)) app.get(route, async (_request, reply) => reply.type(type).send(readFileSync(join(core.root,'public',file))));
  const body = (request: any) => request.body as any;
  const key = (request: any) => String(request.headers['idempotency-key'] ?? '');
  const id = (request: any) => String(request.params.id);
  let lastPlanRefresh=0;
  app.get('/v1/subscription',async request=>{const intent=z.object({intent:z.string().max(32).optional()}).parse(request.query??{}).intent;if(intent==='plan')subscription.scheduleEligibility();const state=subscription.snapshot();if(state.configured&&state.checked_at&&Date.now()-state.checked_at>86400_000&&Date.now()-lastPlanRefresh>1800_000){lastPlanRefresh=Date.now();void subscription.refresh().catch(()=>{});}return state;});
  app.post('/v1/subscription/refresh',async()=>subscription.refresh());
  app.post('/v1/subscription/checkout',async request=>{const {plan}=z.strictObject({plan:z.enum(['monthly','yearly']).optional()}).parse(body(request)??{});return subscription.checkout(plan??'monthly');});
  app.post('/v1/subscription/portal',async()=>subscription.portal());
  app.post('/v1/subscription/studio',async()=>({ok:true}));
  app.post('/v1/pro/optimize',async request=>{const v=optimizationSchema.parse(body(request));const model=(await library.snapshot()).installed.find(m=>m.key===v.key);if(!model)throw Error('Escolha um modelo instalado.');const result=optimizeContext(model,memoryStatus().available_memory_bytes,v.mode,v.options);pro.profile(v.key,result.options);return result;});
  app.get('/v1/pro/media',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async()=>proMedia.status());
  app.post('/v1/pro/media/install-voice',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async()=>proMedia.install());
  app.post('/v1/pro/media/stop',async()=>{await proMedia.close();aux.stop();return {ok:true};});
  app.post('/v1/pro/media/voice',async request=>{const v=z.object({id:z.string().min(1).max(120)}).parse(body(request));return proMedia.select(v.id);});
  app.post('/v1/pro/media/speak',async request=>exclusive(async()=>{if(core.vault.locked||pro.busy||chats.busy||gateway.busy||aux.busy)throw Error('Aguarde o motor atual.');const v=z.object({text:z.string().trim().min(1).max(4000),speed:z.number().min(.5).max(2).default(1),voice:z.string().min(1).max(120).optional()}).parse(body(request));return proMedia.speak(v.text,v.speed,v.voice);}));
  app.get('/v1/pro/media/audio/:id',async(request,reply)=>reply.type('audio/wav').send(proMedia.audio(id(request))));
  app.post('/v1/pro/media/inpaint',{bodyLimit:15*1024**2},async request=>exclusive(async()=>{if(core.vault.locked||pro.busy||chats.busy||gateway.busy||aux.busy||proMedia.busy)throw Error('Aguarde o motor atual.');const v=z.object({prompt:z.string().min(1).max(4000),image:z.string().max(7*1024**2),mask:z.string().max(7*1024**2),steps:z.number().int().min(4).max(40).default(20),strength:z.number().min(.1).max(1).default(.75)}).parse(body(request));return aux.generate('sd15',v.prompt,v.steps,{image:Buffer.from(v.image,'base64'),mask:Buffer.from(v.mask,'base64'),strength:v.strength});}));
  app.get('/v1/pro',async()=>pro.snapshot());
  app.post('/v1/pro/queue',async request=>pro.queue(z.strictObject({paused:z.boolean()}).parse(body(request)).paused));
  app.post('/v1/pro/jobs/:id/priority',async request=>pro.prioritize(id(request),z.strictObject({priority:z.number().int().min(0).max(2)}).parse(body(request)).priority));
  app.post('/v1/pro/templates',async request=>pro.template(body(request)));
  app.delete('/v1/pro/templates/:id',async request=>pro.removeTemplate(id(request)));

  app.post('/v1/pro/projects',async request=>pro.project(body(request)));
  app.delete('/v1/pro/projects/:id',async request=>pro.removeProject(id(request)));
  app.post('/v1/pro/assistants',async request=>pro.assistant(body(request)));
  app.delete('/v1/pro/assistants/:id',async request=>pro.removeAssistant(id(request)));
  app.post('/v1/pro/documents',{bodyLimit:18*1024**2},async request=>pro.document(body(request)));
  app.delete('/v1/pro/documents/:id',async request=>pro.removeDocument(id(request)));
  app.post('/v1/pro/search',async request=>{const v=z.object({project:z.string().uuid(),query:z.string().max(2000)}).parse(body(request));return pro.search(v.project,v.query);});
  app.post('/v1/pro/jobs',async request=>pro.enqueue(body(request)));
  app.post('/v1/pro/jobs/:id/cancel',async request=>pro.cancel(id(request)));
  app.post('/v1/pro/automations',async request=>pro.automation(body(request)));
  app.get('/v1/pro/diagnostics',async()=>pro.diagnostics());
  app.post('/v1/pro/profiles',async request=>{const v=z.object({key:z.string().max(512),options:optionsSchema}).parse(body(request));return pro.profile(v.key,v.options);});
  app.get('/v1/pro/projects/:id/export/:format',async(request,reply)=>{const {format}=z.object({format:z.enum(['md','docx','xlsx','pptx'])}).parse(request.params);const file=await pro.export(id(request),format);return reply.type(file.type).header('Content-Disposition',`attachment; filename="localneuron.${file.ext}"`).send(file.buffer);});
  app.get('/v1/pro/backups',async()=>pro.backups());
  app.get('/v1/pro/backups/:id',async(request,reply)=>reply.type('application/json').header('Content-Disposition','attachment; filename=LocalNeuron-backup.json').send(pro.backupFile(id(request))));
  app.post('/v1/pro/backup',{bodyLimit:180*1024**2},async request=>{const v=z.object({password:z.string().min(12).max(1024),studio:z.unknown()}).parse(body(request));return pro.backup(v.password,v.studio);});
  for(const action of ['inspect','restore'] as const)app.post('/v1/pro/backup/'+action,{bodyLimit:245*1024**2},async request=>{const v=z.object({password:z.string().max(1024),backup:z.unknown()}).parse(body(request));return action==='inspect'?pro.inspectBackup(v.backup,v.password):pro.restore(v.backup,v.password);});
  app.get('/v1/huggingface/brands',async()=>({brands:HF_BRANDS}));
  app.get('/v1/huggingface/account',async()=>hfAccount.status());
  app.post('/v1/huggingface/account',async request=>{const {token}=z.strictObject({token:z.string().max(220)}).parse(body(request));return hfAccount.connect(token);});
  app.delete('/v1/huggingface/account',async()=>{if(library.active||mediaDownloads.busy)throw Error('Pause o download antes de desconectar a conta.');return hfAccount.disconnect();});
  app.post('/v1/model-library/check',async request=>{const {id}=z.strictObject({id:z.string().max(60)}).parse(body(request));return library.access.check((()=>{const m=library.catalog.find(m=>m.id===id);if(!m)throw Error('Modelo não encontrado');return m;})());});
  app.get('/v1/huggingface',async request=>{const q=z.object({author:z.string().max(80).default('Qwen'),query:z.string().max(120).default(''),cursor:z.string().max(2000).optional()}).parse(request.query);return searchHF(q.author,q.query,q.cursor,hfAccount.token());});
  app.post('/v1/huggingface/versions',async request=>{const {repo}=z.strictObject({repo:z.string().max(180)}).parse(body(request));return hfVersions(repo,hfAccount.token());});
  app.post('/v1/huggingface/add',async request=>{const {repo,variant}=z.strictObject({repo:z.string().max(180),variant:z.string().regex(/^[a-f0-9]{20}$/).optional()}).parse(body(request));return library.addHF(repo,variant);});
  const exoIdle=()=>{if(chats.busy||gateway.busy||gateway.status().enabled||pro.busy||core.jobs.size||library.busy||aux.busy||proMedia.busy)throw Error('Aguarde a IA terminar e desligue Minha API antes de alterar a Rede EXO.');};
  app.get('/v1/exo',async()=>{await runtime.exo.refresh();return runtime.exo.snapshot();});
  app.post('/v1/exo/config',async request=>exclusive(async()=>{exoIdle();return runtime.exo.configure(body(request));}));
  app.post('/v1/exo/install',async()=>{exoIdle();return runtime.exo.installer.install();});
  app.post('/v1/exo/install/cancel',async()=>runtime.exo.installer.cancel());
  app.post('/v1/exo/start',async()=>exclusive(async()=>{exoIdle();return runtime.exo.start();}));
  app.post('/v1/exo/stop',async()=>exclusive(async()=>{exoIdle();return runtime.exo.stop();}));
  app.post('/v1/exo/prepare',async request=>exclusive(async()=>{exoIdle();const v=z.strictObject({model:z.string().min(1).max(400),nodes:z.number().int().min(1).max(128),sharding:z.enum(['Pipeline','Tensor']).default('Pipeline'),selected:z.array(z.string().min(1).max(150)).max(128).default([])}).parse(body(request));return runtime.exo.prepare(v.model,v.nodes,v.sharding,v.selected);}));
  app.post('/v1/exo/remove',async request=>exclusive(async()=>{exoIdle();const v=z.strictObject({id:z.string().min(1).max(150)}).parse(body(request));return runtime.exo.remove(v.id);}));
  app.get('/v1/server-mode', async () => serverMode.snapshot());
  app.post('/v1/server-mode/role', async request => serverMode.setRole(body(request)));
  app.post('/v1/server-mode/map', async () => serverMode.map());
  app.post('/v1/server-mode/preview', async request => serverMode.preview(body(request)));
  app.get('/v1/server-gateway', async () => serverGateway.status());
  app.post('/v1/server-gateway/code', async () => serverGateway.createCode());
  app.post('/v1/server-gateway/open', async request => serverGateway.open(body(request)));
  app.post('/v1/server-gateway/revoke', async request => serverGateway.revoke(body(request)));
  app.post('/v1/server-gateway/stop', async () => serverGateway.stop());
  app.get('/v1/engines',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async()=>({engines:[{name:'EXO',use:'Texto · execução distribuída entre máquinas',available:runtime.exo.connected,requirement:'Abra Rede EXO. Mac Apple Silicon com macOS 26.2+ para o motor gerenciado; outros sistemas podem conectar um servidor EXO compatível.'},{name:'llama.cpp',use:'Conversa, escrita e código · GGUF',available:runtime.ggufAvailable,requirement:'Mac ARM64/Metal, Windows x64/CPU, Linux x64/CPU. Arquitetura e quantização precisam ser compatíveis.'},{name:'MLX + MLX LM',use:'Texto · pastas MLX',available:runtime.mlxAvailable,requirement:'Somente Mac com Apple Silicon. Importação de pasta MLX no Chat.'},...aux.snapshot().engines.map(e=>({name:e.name==='whisper'?'whisper.cpp':'stable-diffusion.cpp',use:e.name==='whisper'?'Transcrição · modelos Whisper do Estúdio':'Imagem SD 1.5 e vídeo Wan 2.1 do Estúdio',available:e.available,requirement:e.name==='whisper'?'Perfis tiny, base, small e medium.':'Perfis integrados específicos; macOS 26+, Windows x64 ou Linux compatível.'})),{name:'Voz do sistema',use:'Narração · síntese nativa',available:(await proMedia.status()).voice.ready,requirement:(await proMedia.status()).voice.message||'Voz nativa do sistema, em português brasileiro. Não há download de voz.'}]}));
  app.get('/v1/local-engines',async()=>aux.snapshot());
  app.get('/v1/local-engines/gallery',async()=>aux.gallery());
  app.post('/v1/local-engines/download',async request=>{const {id}=z.strictObject({id:z.string().max(100)}).parse(body(request));if(mediaDownloads.busy||library.active)throw Error('Pause o outro download antes de iniciar este.');return aux.startDownload(id);});
  app.post('/v1/local-engines/cancel-download',async()=>{await aux.cancelDownload();return {ok:true};});
  app.post('/v1/local-engines/stop',async()=>{aux.stop();return {ok:true};});
  app.post('/v1/local-engines/transcribe',{bodyLimit:4*1024*1024},async request=>exclusive(async()=>{if(core.vault.locked||core.jobs.size||chats.busy||gateway.busy||runtime.busy)throw new Error('Aguarde a IA terminar antes de transcrever.');const {model,audio,language}=z.strictObject({model:z.string().max(100),language:z.enum(['pt','en','es','auto']).default('pt'),audio:z.string().min(1).max(3840064).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(body(request));return aux.transcribe(model,Buffer.from(audio,'base64'),language);}));
  app.post('/v1/local-engines/generate',async request=>exclusive(async()=>{if(core.vault.locked||core.jobs.size||chats.busy||gateway.busy||runtime.busy)throw new Error('Aguarde a IA terminar antes de gerar mídia.');const {model,prompt,steps,...options}=z.strictObject({model:z.string().max(100),prompt:z.string().trim().min(1).max(4000),steps:z.number().int().min(4).max(40).default(20),seed:z.number().int().min(0).max(2147483646).optional(),negative:z.string().max(2000).optional(),aspect:z.enum(['1:1','16:9','9:16']).default('1:1')}).parse(body(request));return aux.generate(model,prompt,steps,options);}));
  app.get('/v1/local-engines/artifacts/:id',async(request,reply)=>{const artifact=aux.artifact(String((request.params as any).id));return reply.type(artifact.type).header('Content-Disposition','inline').send(readFileSync(artifact.file));});
  app.post('/v1/session', async (_request, reply) => reply.header('Set-Cookie', `colmeia=${token}; HttpOnly; SameSite=Strict; Path=/`).send({ ok: true }));
  app.get('/v1/status', async () => { const status = await core.status(); return { ...status, needs_migration: status.vault_exists && status.locked && !hasKey(core.directory) }; });
  const vaultLimit = { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } };
  const deviceHeader = (request: { headers: Record<string, string | string[] | undefined> }) => { const header = request.headers['x-localneuron-device']; const presented = Array.isArray(header) ? header[0] : header ?? ''; return Boolean(deviceNonce) && equal(presented, deviceNonce); };
  const rejectPassword = () => { failedUnlocks++; if (failedUnlocks >= 3) retryAt = Date.now() + 30000; };
  app.post('/v1/vault/device-open', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    const { secret } = z.strictObject({ secret: z.string().min(12).max(1024) }).parse(body(request));
    if (!hasKey(core.directory)) discardUnkeyedMigration(core.vault);
    if (existsSync(migrationPath(core.vault.path)) && !resumeVaultMigration(core.vault, secret)) abortVaultMigration(core.vault);
    await openCoreWithSecret(core, secret);
    await chats.recover();
    return { ok: true };
  });
  app.post('/v1/vault/device-migrate', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    if (Date.now() < retryAt) throw new Error('Aguarde antes de tentar outra senha');
    const { password, secret } = z.strictObject({ password: z.string().min(1).max(1024), secret: z.string().min(12).max(1024) }).parse(body(request));
    if (hasKey(core.directory)) throw new Error('O cofre deste computador já tem chave.');
    try { prepareVaultMigration(core.vault, password, secret); failedUnlocks = 0; return { prepared: true }; }
    catch (error) { rejectPassword(); throw error; }
  });
  app.post('/v1/vault/device-commit', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    commitVaultMigration(core.vault);
    return { ok: true };
  });
  app.post('/v1/vault/device-abort', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    abortVaultMigration(core.vault);
    return { ok: true };
  });
  app.post('/v1/vault/device-fresh', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    const { secret } = z.strictObject({ secret: z.string().min(12).max(1024) }).parse(body(request));
    try {
      await beginFreshDeviceSpace(core, secret);
      crews.bindDatabase(core.store.db);
      await chats.recover();
      return { ok: true };
    } catch (error) {
      crews.bindDatabase(core.store.db);
      throw error;
    }
  });
  app.post('/v1/vault/device-import', vaultLimit, async (request, reply) => {
    if (!deviceHeader(request)) return reply.code(403).send({ error: 'Origem do dispositivo recusada' });
    if (Date.now() < retryAt) throw new Error('Aguarde antes de tentar outra senha');
    const { name, password, secret } = z.strictObject({ name: z.string().min(1).max(80), password: z.string().min(1).max(1024), secret: z.string().min(12).max(1024) }).parse(body(request));
    try {
      await importLegacyVault(core, secret, name, password);
      failedUnlocks = 0;
      crews.bindDatabase(core.store.db);
      await chats.recover();
      return { ok: true };
    } catch (error) {
      crews.bindDatabase(core.store.db);
      if ((error as Error).message.includes('incorreta')) rejectPassword();
      throw error;
    }
  });
  app.post('/v1/vault/migrate', vaultLimit, async request => {
    if (deviceNonce) throw new Error('Abra o aplicativo para concluir esta etapa.');
    if (Date.now() < retryAt) throw new Error('Aguarde antes de tentar outra senha');
    const { password } = z.strictObject({ password: z.string().min(1).max(1024) }).parse(body(request));
    if (hasKey(core.directory)) throw new Error('O cofre deste computador já tem chave.');
    if (!core.vault.exists) throw new Error('Cofre ausente');
    const secret = createSecret();
    let prepared = false, stored = false, committed = false;
    try {
      prepareVaultMigration(core.vault, password, secret);
      prepared = true;
      storeKey({ directory: core.directory, secret, safeStorage: null, warn: message => console.warn(message) });
      stored = true;
      commitVaultMigration(core.vault);
      committed = true;
      await openCoreWithSecret(core, secret);
      await chats.recover();
      removeLegacyAccess(core.directory);
      failedUnlocks = 0;
      return { ok: true };
    } catch (error) {
      if (!committed) {
        abortVaultMigration(core.vault);
        if (stored) removeKey(core.directory);
      }
      if (!prepared) rejectPassword();
      throw error;
    }
  });
  app.post('/v1/vault/skip-legacy', vaultLimit, async request => {
    if (deviceNonce) throw new Error('Abra o aplicativo para concluir esta etapa.');
    if (hasKey(core.directory)) throw new Error('O cofre deste computador já tem chave.');
    const secret = createSecret();
    let stored = false;
    try {
      storeKey({ directory: core.directory, secret, safeStorage: null, warn: message => console.warn(message) });
      stored = true;
      await beginFreshDeviceSpace(core, secret);
      crews.bindDatabase(core.store.db);
      await chats.recover();
      return { ok: true };
    } catch (error) {
      crews.bindDatabase(core.store.db);
      if (stored && !vaultAccepts(core.vault.path, secret)) removeKey(core.directory);
      throw error;
    }
  });
  app.get('/v1/vault/legacy', vaultLimit, async () => ({ backups: listLegacyBackups(core.directory).map(({ name, stamp, postgres }) => ({ name, stamp, postgres })) }));
  app.post('/v1/vault/legacy/import', vaultLimit, async request => {
    if (deviceNonce) throw new Error('Abra o aplicativo para concluir esta etapa.');
    if (Date.now() < retryAt) throw new Error('Aguarde antes de tentar outra senha');
    const { name, password } = z.strictObject({ name: z.string().min(1).max(80), password: z.string().min(1).max(1024) }).parse(body(request));
    const secret = loadKey({ directory: core.directory, safeStorage: null });
    if (!secret) throw new Error('A chave deste computador não está disponível.');
    try {
      await importLegacyVault(core, secret, name, password);
      failedUnlocks = 0;
      crews.bindDatabase(core.store.db);
      await chats.recover();
      return { ok: true };
    } catch (error) {
      crews.bindDatabase(core.store.db);
      if ((error as Error).message.includes('incorreta')) rejectPassword();
      throw error;
    }
  });
  for (const route of ['setup','unlock'] as const) app.post('/v1/' + route, async request => {
    if (Date.now() < retryAt) throw new Error('Aguarde antes de tentar outra senha');
    const { password } = z.strictObject({ password: z.string().min(1).max(1024) }).parse(body(request));
    try { await core[route](password); await chats.recover(); failedUnlocks = 0; return { ok: true }; }
    catch (error) { failedUnlocks++; if (failedUnlocks >= 3) retryAt = Date.now() + 30000; throw error; }
  });
  app.post('/v1/experience/templates',async request=>botTemplates(z.strictObject({use:z.enum(['personal','work','both'])}).parse(body(request)).use));
  app.get('/v1/experience/benchmark',async()=>experienceJobs.benchmark);
  app.post('/v1/experience/benchmark',async request=>experienceJobs.test(z.strictObject({key:z.string().min(1).max(512)}).parse(body(request)).key));
  app.post('/v1/experience/benchmark/stop',async()=>experienceJobs.stop());
  app.get('/v1/experience/room',async()=>experienceJobs.room);
  app.post('/v1/experience/room',async request=>experienceJobs.collaborate(body(request)));
  app.post('/v1/experience/room/stop',async()=>experienceJobs.stop());
  app.get('/v1/connections/oauth/callback',async(request,reply)=>{const v=z.object({state:z.string().min(32).max(128),code:z.string().min(1).max(4096)}).parse(request.query);await connections.callback(v.state,v.code);return reply.type('text/plain; charset=utf-8').send('Autorização recebida. Volte ao LocalNeuron e atualize Conexões.');});
  app.get('/v1/computer-control',async()=>computerControl.status());
  app.post('/v1/computer-control',async request=>{const v=z.strictObject({enabled:z.boolean()}).parse(body(request));if(!v.enabled)return computerControl.stop();if(!computerControl.available)throw Error('Abra o aplicativo desktop para usar este controle.');computerControl.enabled=true;return computerControl.status();});
  app.get('/v1/connections',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async()=>connections.list());
  app.get('/v1/connections/:id',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async request=>connections.get(id(request)));
  app.post('/v1/connections',async request=>connections.add(body(request)));
  app.patch('/v1/connections/:id',async request=>{if(chats.busy)throw Error('Pare a resposta antes de reconectar.');return connections.update(id(request),body(request));});
  app.post('/v1/connections/:id/test',async request=>{if(chats.busy)throw Error('Pare a resposta antes de reconectar.');return connections.test(id(request));});
  app.delete('/v1/connections/:id',async request=>connections.remove(id(request)));
  app.get('/v1/mcp-servers',{ config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },async()=>mcpServers.list());
  app.post('/v1/mcp-servers',async request=>mcpServers.add(body(request)));
  app.post('/v1/mcp-servers/:id/test',async request=>{if(chats.busy)throw Error('Pare a resposta antes de testar o servidor MCP.');return mcpServers.test(id(request));});
  app.delete('/v1/mcp-servers/:id',async request=>{if(chats.busy)throw Error('Pare a resposta antes de remover o servidor MCP.');return mcpServers.remove(id(request));});
  app.get('/v1/personality',async()=>({enabled:await personality()}));
  app.post('/v1/personality',async request=>experience.personality(body(request),key(request)));
  app.get('/v1/editor',async()=>editor.status());
  app.post('/v1/editor/plan',async request=>editor.propose(body(request)));
  app.post('/v1/editor/apply',async request=>editor.apply(body(request)));
  app.post('/v1/editor/stop',async()=>{await editor.close();return {ok:true};});
  app.get('/v1/music',async()=>music.status());
  app.get('/v1/music/models',async()=>music.check());
  app.get('/v1/music/gallery',async()=>music.gallery());
  app.get('/v1/music/artifacts/:id',async(request,reply)=>reply.type('audio/wav').send(readFileSync(music.artifact(id(request)))));
  const musicIdle=(inside=false)=>{if(library.quantizer.running)throw Error('Aguarde a quantização terminar ou cancele-a.');if(core.vault.locked||(!inside&&operationBusy)||chats.busy||aux.busy||proMedia.busy||pro.busy||gateway.status().enabled||gateway.busy||experienceJobs.busy||editor.busy||core.jobs.size||library.busy)throw Error('Aguarde a IA atual antes de usar música.');};
  app.post('/v1/music/install',async()=>{musicIdle();return music.install();});
  app.post('/v1/music/start',async()=>{musicIdle();return exclusive(async()=>{musicIdle(true);for(const model of runtime.status().models)await runtime.unload(model);return music.start();});});
  app.post('/v1/music/connection',async request=>music.configure(body(request)));
  app.post('/v1/music/generate',async request=>{musicIdle();return music.generate(body(request));});
  app.post('/v1/music/stop',async()=>music.stop());
  app.get('/v1/updates',async()=>updates.status());
  app.post('/v1/updates/check',async request=>updates.check(z.strictObject({force:z.boolean().default(false)}).parse(body(request)).force));
  app.post('/v1/updates/preferences',async request=>updates.preferences(body(request)));
  app.post('/v1/updates/dismiss',async request=>updates.dismiss(body(request)));
  app.post('/v1/experience/playbooks',async request=>experience.upgrade(key(request)));
  app.post('/v1/experience/deploy',async request=>{
    const v=z.strictObject({use:z.enum(['personal','work','both']),model:z.string().max(512).optional()}).parse(body(request));
    if(chats.busy)throw Error('Aguarde a tarefa atual antes de ativar a equipe.');
    const exp=await experience.snapshot(),models=(await library.snapshot()).installed;
    const candidate=v.model||exp.profile.selected_model;
    let selected=models.find(m=>m.key===candidate);
    if(v.model&&!selected)throw Error('Escolha um modelo instalado.');
    if(!selected){const rec=await recommendations(library,aux,core.directory,'chat',exp.profile.objectives);selected=models.find(m=>m.key===rec.models.filter(r=>r.installed).sort((a,b)=>b.bytes-a.bytes)[0]?.key);}
    if(!selected)throw Error('Instale uma IA compatível em Modelos para ativar sua equipe. Nenhum download foi iniciado.');
    const deployKey=z.string().regex(/^[a-zA-Z0-9_-]{8,90}$/).parse(key(request));
    await experience.upgrade(deployKey+'-methods');
    const bots=await experience.suggest({use:v.use,model:selected.key},deployKey);
    return {bots,model:selected.key};
  });
  app.post('/v1/experience/bots/:id/run',async request=>exclusive(async()=>{
    const v=z.strictObject({objective:z.string().trim().min(1).max(12000)}).parse(body(request));
    if(crewTalk?.busy)throw Error('Aguarde a conversa da equipe.');
    if(chats.busy||aux.busy||proMedia.busy||pro.busy||experienceJobs.busy||gateway.status().enabled||gateway.busy||core.jobs.size||library.busy||music.running||music.busy||editor.busy)throw Error('Aguarde a tarefa atual ou pare o outro motor antes de começar.');
    const requestKey=z.string().regex(/^[a-zA-Z0-9_-]{8,90}$/).parse(key(request));
    const bot=(await experience.snapshot()).bots.find(b=>b.id===id(request));if(!bot)throw Error('Bot não encontrado.');
    if(!bot.model)throw Error('Ative a equipe com uma IA instalada primeiro.');
    const loaded=await library.load(bot.model,8192);
    const chat=await chats.create(requestKey+'-chat',{bot_id:bot.id,preferred_model:bot.model});
    await chats.send(chat.id,loaded.instance_id,v.objective,requestKey+'-send',optionsSchema.parse({context:8192,max_tokens:2048,reasoning:'off'}),false,bot.access,[],bot.model);
    return {id:chat.id,model:bot.model};
  }));
  app.get('/v1/experience',async()=>experience.snapshot());
  app.get('/v1/experience/hardware',async()=>hardware(core.directory));
  app.post('/v1/experience/profile',async request=>experience.profile(body(request),key(request)));
  app.post('/v1/experience/team',async request=>experience.suggest(body(request),key(request)));
  app.post('/v1/experience/bots',async request=>{if(chats.busy)throw Error('Pare a resposta antes de editar permissões.');return experience.bot(body(request),key(request));});
  app.delete('/v1/experience/bots/:id',async request=>experience.remove(id(request)));
  app.post('/v1/experience/recommendations',async request=>{const v=z.strictObject({kind:z.enum(['chat','image','video']),objective:z.string().max(2000).default('')}).parse(body(request));return recommendations(library,aux,core.directory,v.kind,v.objective);});
  app.get('/v1/resources',async()=>({...memoryStatus(),total_memory_bytes:totalmem(),generation_busy:music.busy||editor.busy||chats.busy||gateway.busy||aux.busy||Boolean(crewTalk?.busy),library_busy:library.busy,updated_at:Date.now()}));
  app.post('/v1/sharing/keys',async request=>gateway.addKey(body(request)));
  app.post('/v1/sharing/keys/:id',async request=>gateway.updateKey(id(request),body(request)));
  app.delete('/v1/sharing/keys/:id',async request=>gateway.removeKey(id(request)));
  app.get('/v1/sharing',async()=>gateway.status());
  app.post('/v1/sharing/key',async request=>exclusive(async()=>{if(core.vault.locked)throw new Error('Cofre bloqueado');z.strictObject({}).parse(body(request));return gateway.rotate();}));
  app.post('/v1/sharing/revoke',async request=>{z.strictObject({}).parse(body(request));return gateway.revoke();});
  app.post('/v1/sharing/stop',async request=>{z.strictObject({}).parse(body(request));return gateway.stop();});
  app.post('/v1/sharing/start',async request=>exclusive(async()=>{
    if(gateway.status().enabled)throw new Error('Desligue a API antes de mudar o modelo.');
    if(library.quantizer.running)throw new Error('Aguarde a quantização terminar ou cancele-a.');
    if(core.vault.locked||chats.busy||gateway.busy||core.jobs.size)throw new Error('Aguarde a IA terminar antes de compartilhar.');
    const data=z.strictObject({host:z.string().max(50),key:z.string().min(1).max(512),trusted_network:z.boolean().default(false),options:optionsSchema.optional()}).parse(body(request));
    if(data.host!=='127.0.0.1'&&!data.trusted_network)throw new Error('Confirme que esta é uma rede privada confiável ou VPN.');
    if(aux.busy||proMedia.busy)throw new Error('Aguarde o motor de voz ou imagem.');const options=optionsSchema.parse(data.options||{}),model=await library.load(data.key,options.context);return gateway.start(data.host,model.instance_id,options);
  }));
  app.get('/v1/assistant',async()=>toolbox.status());
  app.get('/v1/assistant/artifacts/:id',async(request,reply)=>{const value=await toolbox.artifact(id(request));return reply.type('application/octet-stream').header('Content-Disposition',`attachment; filename*=UTF-8''${encodeURIComponent(value.name)}`).send(value.content);});
  app.post('/v1/assistant/folder',async request=>{if(chats.busy)throw new Error('Pare a resposta antes de trocar a pasta.');const {folder}=z.strictObject({folder:z.string().max(2048).nullable()}).parse(body(request));return toolbox.chooseFolder(folder);});
  app.post('/v1/assistant/approve',async request=>{const {id,allow}=z.strictObject({id:z.string().uuid(),allow:z.boolean()}).parse(body(request));return toolbox.approve(id,allow);});
  app.get('/v1/workspace', async () => core.snapshot());
  app.post('/v1/chats/attachments',{bodyLimit:18*1024**2},async request=>{
    const v=z.strictObject({name:z.string().min(1).max(240),data:z.string().max(16*1024**2).regex(/^[A-Za-z0-9+/]+={0,2}$/)}).parse(body(request));
    return prepareAttachment(v.name,Buffer.from(v.data,'base64'));
  });
  app.post('/v1/chats/:id/memory',async request=>{const v=z.strictObject({memory:z.string().max(6000)}).parse(body(request));return chats.memory(id(request),v.memory);});
  app.post('/v1/chats/:id/fork',async request=>{const v=z.strictObject({message:z.string().uuid(),edit:z.boolean().default(false)}).parse(body(request));return chats.fork(id(request),v.message,v.edit,key(request));});
  app.post('/v1/chats/:id/to-pro',async request=>{const v=z.strictObject({message:z.string().uuid()}).parse(body(request));const chat=(await chats.list()).find(c=>c.id===id(request));const message=chat?.messages.find(m=>m.id===v.message&&m.role==='assistant'&&m.status==='complete');if(!chat||!message)throw Error('Escolha uma resposta concluída.');if(message.content.length>200000)throw Error('Resposta maior que o editor Pro. Copie um trecho menor.');return pro.project({name:chat.title.slice(0,100),body:message.content.slice(0,200000),memory:chat.memory||''});});
  app.get('/v1/chats', async () => chats.list());
  app.post('/v1/chats', async request => { const metadata=z.strictObject({bot_id:z.string().uuid().optional(),preferred_model:z.string().max(512).optional()}).parse(body(request)); return chats.create(key(request),metadata); });
  app.post('/v1/chats/:id/send', {bodyLimit:2*1024**2}, async request => exclusive(async () => {
    const data = z.strictObject({ model: z.string().min(1).max(512), model_key:z.string().max(512).optional(), content: z.string().trim().min(1).max(131072), options:optionsSchema.optional(), retry:z.boolean().default(false), edit:z.string().uuid().optional(), access:accessSchema.optional(),attachments:z.array(attachmentSchema).max(4).default([]) }).parse(body(request));
    if(library.quantizer.running)throw new Error('Aguarde a quantização terminar ou cancele-a.');
    if(crewTalk?.busy)throw new Error('Aguarde a conversa da equipe.');
    if(aux.busy||proMedia.busy)throw new Error('Aguarde o motor de voz ou imagem.');
    if(gateway.busy)throw new Error('A IA está atendendo uma chamada da API. Tente em instantes.');
    return chats.send(id(request), data.model, data.content, key(request), data.options, data.retry,data.access,data.attachments,data.model_key,data.edit);
  }));
  app.post('/v1/chats/:id/stop', async request => { z.strictObject({}).parse(body(request)); return chats.stop(id(request)); });
  app.post('/v1/chats/:id/rename',async request=>{const {title}=z.strictObject({title:z.string().trim().min(1).max(100)}).parse(body(request));return chats.rename(id(request),title);});
  app.post('/v1/chats/:id/pin',async request=>{const {pinned}=z.strictObject({pinned:z.boolean()}).parse(body(request));return chats.pin(id(request),pinned);});
  app.delete('/v1/chats/:id',async request=>chats.remove(id(request)));
  app.get('/v1/models', async () => localModels());
  const libraryState = () => {
    const media = mediaDownloads.snapshot();
    const profiles = aux.snapshot().models.filter(model => model.kind !== 'speech');
    const studio = aux.download ?? null;
    const revision = libraryRevision({ busy: library.busy, jobs: Object.values(library.jobs), media, studio, profiles, catalogIds: library.catalog.map(model => model.id), access: library.access.summary(library.catalog) });
    return { media, profiles, studio, revision };
  };
  app.get('/v1/model-library/progress', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async () => {
    const state = libraryState();
    const memory = memoryStatus();
    const disk = statfsSync(library.directory);
    return { revision: state.revision, busy: library.busy, disk_free_bytes: disk.bavail * disk.bsize, available_memory_bytes: memory.available_memory_bytes, total_memory_bytes: totalmem(), jobs: Object.values(library.jobs).map(job => ({ id: job.id, state: job.state, downloaded: job.downloaded, total: job.total, error: job.error, model_key: job.model_key })), quantize: library.quantizer.view(), media_downloads: { busy: state.media.busy, jobs: state.media.jobs.map(job => ({ model: job.model, file: job.file, state: job.state, downloaded: job.downloaded, total: job.total, error: job.error })) }, studio_download: state.studio };
  });
  app.get('/v1/model-library', async (request, reply) => {
    const state = libraryState();
    const etag = `"${state.revision}"`;
    reply.header('etag', etag);
    if (request.headers['if-none-match'] === etag) return reply.code(304).send();
    const json = JSON.stringify({ ...await library.snapshot(), media_downloads: state.media, media_profiles: state.profiles, studio_download: state.studio, revision: state.revision });
    return reply.type('application/json; charset=utf-8').send(json);
  });
  app.get('/v1/media-downloads',async()=>mediaDownloads.snapshot());
  app.post('/v1/media-downloads',async request=>{const {model,file}=z.strictObject({model:z.string().max(100),file:z.number().int().min(0).max(999)}).parse(body(request));if(library.active||aux.download?.state==='downloading')throw Error('Aguarde ou pause o outro download antes de baixar pesos visuais.');return mediaDownloads.download(model,file);});
  app.post('/v1/media-downloads/pause',async()=>mediaDownloads.pause());
  app.post('/v1/model-library/engine', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); z.strictObject({}).parse(body(request)); return library.startEngine(); }));
  app.post('/v1/model-library/import-mlx', async request => exclusive(async () => {
    library.assertQuantizeIdle();
    if (core.vault.locked || chats.busy || library.busy || gateway.busy) throw new Error('Aguarde a operação atual antes de importar.');
    const {folder}=z.strictObject({folder:z.string().min(1).max(2048)}).parse(body(request));
    const imported=await runtime.importMlx(folder);
    return {key:imported.key,display_name:imported.display_name,size_bytes:imported.size_bytes};
  }));
  app.post('/v1/model-library/download', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { id } = z.strictObject({ id: z.string().max(60) }).parse(body(request)); if(mediaDownloads.busy||aux.download?.state==='downloading')throw Error('Pause o download visual antes de iniciar outro.');return library.download(id); }));
  app.post('/v1/model-library/cancel', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { id } = z.strictObject({ id: z.string().max(60) }).parse(body(request)); return library.cancel(id); }));
  app.post('/v1/model-library/install', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { id } = z.strictObject({ id: z.string().max(60) }).parse(body(request)); return library.install(id); }));
  app.post('/v1/model-library/load', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { key,context } = z.strictObject({ key: z.string().min(1).max(512),context:z.number().int().min(2048).max(131072).default(16384) }).parse(body(request)); if ((await core.snapshot()).tasks.some(task => task.state === 'running')) throw new Error('Aguarde a entrega atual terminar antes de carregar outro modelo'); if (chats.busy||gateway.busy||aux.busy) throw new Error('Pare a resposta atual antes de preparar outra IA.'); if(gateway.status().enabled&&runtime.owns(key)&&runtime.owns(gateway.status().local_model)&&gateway.status().local_model!==key)throw new Error('Desligue Minha API antes de trocar a IA do motor integrado.'); return library.load(key,context); }));
  app.post('/v1/model-library/unload', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { instance } = z.strictObject({ instance: z.string().min(1).max(512) }).parse(body(request)); if ((await core.snapshot()).tasks.some(task => task.state === 'running' && task.model === instance)) throw new Error('Este modelo está trabalhando em uma entrega. Pause a entrega primeiro.'); if (chats.busy||gateway.busy||aux.busy) throw new Error('Pare a resposta atual antes de liberar memória.'); if(gateway.status().enabled&&gateway.status().local_model===instance)throw new Error('Desligue Minha API antes de liberar o modelo compartilhado.'); return library.unload(instance); }));
  const quantizePreset = z.enum(['equilibrado', 'menor', 'qualidade']);
  app.get('/v1/model-library/quantize', async () => library.quantizer.view());
  app.post('/v1/model-library/quantize/estimate', async request => { if (core.vault.locked) throw new Error('Cofre bloqueado'); const { key, preset } = z.strictObject({ key: z.string().min(1).max(512), preset: quantizePreset }).parse(body(request)); return library.quantizationEstimate(key, preset); });
  app.post('/v1/model-library/quantize', async request => exclusive(async () => {
    if (core.vault.locked) throw new Error('Cofre bloqueado');
    const blocked = otherAiBlocksQuantize({ chats: chats.busy, api: gateway.status().enabled, apiBusy: gateway.busy, aux: aux.busy, pro: pro.busy, jobs: core.jobs.size, music: music.busy || music.running, editor: editor.busy, media: proMedia.busy });
    if (blocked) throw new Error(blocked);
    const { key, preset } = z.strictObject({ key: z.string().min(1).max(512), preset: quantizePreset }).parse(body(request));
    return library.quantizeModel(key, preset);
  }));
  app.post('/v1/model-library/quantize/cancel', async request => { if (core.vault.locked) throw new Error('Cofre bloqueado'); z.strictObject({}).parse(body(request)); return library.quantizer.cancel(); });
  app.post('/v1/model-library/quantize/clear', async request => { if (core.vault.locked) throw new Error('Cofre bloqueado'); z.strictObject({}).parse(body(request)); return library.quantizer.clear(); });
  app.post('/v1/tasks', async request => core.create(body(request), key(request)));
  app.post('/v1/tasks/:id/start', async request => exclusive(async () => { if (core.vault.locked) throw new Error('Cofre bloqueado'); if (chats.busy||gateway.busy||aux.busy) throw new Error('Pare a resposta atual antes de iniciar uma entrega.'); return core.start(id(request), key(request)); }));
  app.post('/v1/tasks/:id/pause', async request => { await core.pause(id(request)); return { ok: true }; });
  app.post('/v1/tasks/:id/cancel', async request => { await core.pause(id(request), true); return { ok: true }; });
  app.post('/v1/tasks/:id/edit', async request => { const data = z.strictObject({ body: z.string().max(262144), expected_hash: z.string().length(64) }).parse(body(request)); return core.edit(id(request), data.body, data.expected_hash, key(request)); });
  app.post('/v1/tasks/:id/restore', async request => { const data = z.strictObject({ version_id: z.string().uuid(), expected_hash: z.string().length(64) }).parse(body(request)); return core.restore(id(request), data.version_id, data.expected_hash, key(request)); });
  app.post('/v1/tasks/:id/review', async request => { const data = z.strictObject({ expected_hash: z.string().length(64), checks: z.array(z.string()).max(10) }).parse(body(request)); return core.review(id(request), data.expected_hash, data.checks, key(request)); });
  app.get('/v1/tasks/:id/download', async (request, reply) => { const state = await core.snapshot(), task = state.tasks.find(t => t.id === id(request)); const version = task?.versions.at(-1); if (!version) throw new Error('Entrega sem arquivo'); return reply.header('Content-Disposition', `attachment; filename="conteudo-${task!.id}.md"`).type('text/markdown; charset=utf-8').send(version.body); });
  app.post('/v1/agents/agent/revoke', async () => { await core.revokeAgent(); return { ok: true }; });
  app.post('/v1/workflows', async request => { const { source } = z.strictObject({ source: z.string().max(32768) }).parse(body(request)); return core.registerWorkflow(source); });
  app.get('/v1/log', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async request => { const { from } = z.object({ from: z.coerce.number().int().min(0).default(0) }).parse(request.query); return (await core.store.entries()).filter(entry => entry.seq > from); });
  app.get('/v1/log/export', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (_request, reply) => reply.header('Content-Disposition','attachment; filename="localneuron-auditoria.json"').send(await core.export()));
  app.post('/v1/log/verify', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async request => { const data = z.strictObject({ bundle: z.unknown(), trusted_fingerprint: z.string().regex(/^[0-9a-f]{64}$/) }).parse(body(request)); return verifyPackage(data.bundle, data.trusted_fingerprint); });
  app.get('/v1/vault/backup', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (_request, reply) => reply.header('Content-Disposition','attachment; filename="localneuron-cofre-cifrado.json"').type('application/json').send(readFileSync(core.vault.path)));
  app.get('/v1/space/export', { config: { rateLimit: { max: 4, timeWindow: '1 minute', errorResponseBuilder: () => ({ statusCode: 429, error: 'Too Many Requests', message: 'Aguarde antes de exportar o espaço novamente.' }) } } }, async (_request, reply) => {
    if (core.vault.locked) throw new Error('Cofre bloqueado');
    const file = join(tmpdir(), `localneuron-espaco-${randomBytes(8).toString('hex')}.zip`);
    try {
      await exportSpace(core, file, async () => {
        await editor.close(); await music.stop(); await computerControl.stop(); await connections.close();
        await experienceJobs.stop(); await mediaDownloads.pause(); await pro.pause(); await proMedia.close(); await aux.close();
        await gateway.stop(); await chats.close();
        if (library.busy) throw new Error('Aguarde o carregamento ou a instalação terminar antes de exportar o espaço.');
        await library.stop();
      });
      return reply.header('Content-Disposition', 'attachment; filename="localneuron-espaco.zip"').type('application/zip').send(readFileSync(file));
    } finally { rmSync(file, { force: true }); }
  });
  app.post('/v1/lock', async () => {await editor.close();await music.stop();await computerControl.stop();await connections.close();await experienceJobs.stop();await mediaDownloads.pause();await pro.pause();await proMedia.close();await aux.close();serverMode.disable();await serverGateway.stop();return exclusive(async () => {
    await aux.close(); await gateway.stop(); await chats.close(); await library.stop(); await runtime.exo.restrictLan();
    for (const task of (await core.snapshot()).tasks.filter(t => t.state === 'running')) await core.pause(task.id);
    await Promise.allSettled([...core.jobs.values()].map(j => j.promise)); core.vault.lock(); return { ok: true };
  });});
  crewTalk = new CrewTalk(crews, async input => {
    const snap = await crews.snapshot();
    const provider = snap.providers.find(item => item.id === input.providerId);
    if (!provider) throw new Error('Provedor não encontrado.');
    if (provider.kind !== 'local') {
      return crewRemoteComplete({
        kind: provider.kind,
        endpoint: provider.endpoint,
        model: input.model,
        leaves_computer: provider.leaves_computer,
        trusted_network: provider.trusted_network,
        acknowledged: provider.acknowledged,
        confirm_remote: provider.confirm_remote,
        enabled: provider.enabled,
        token: crews.tokenFor(provider.id),
      }, input.messages, input.maxTokens, input.signal);
    }
    const loaded = await library.load(input.model, 4096);
    const system = input.messages.filter(message => message.role === 'system').map(message => message.content).join('\n');
    const dialogue = input.messages.filter(message => message.role !== 'system');
    const options = optionsSchema.parse({ context: 4096, max_tokens: Math.min(1024, Math.max(1, input.maxTokens)), temperature: 0.2, reasoning: 'off', system });
    const result = await complete(loaded.instance_id, dialogue, options, input.signal, () => {}, runtime.backend(loaded.instance_id));
    return { text: result.text };
  }, exclusive, () => {
    if (core.vault.locked) return 'Desbloqueie o cofre para continuar.';
    if (chats.busy || gateway.busy || gateway.status().enabled || aux.busy || pro.busy || proMedia.busy || experienceJobs.busy || music.running || music.busy || editor.busy || library.busy) return 'Aguarde a IA atual antes da conversa da equipe.';
    return null;
  });
  registerCrewRoutes(app, crews, crewTalk);
  return { app, token, subscription, library, setOrigin(next: string) { origin = next; } };
}

export async function openLocalServer(directory: string, root: string, env: NodeJS.ProcessEnv = process.env) {
  const preferred = preferredPort(env);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const releaseLock = acquireProcessLock(directory);
  const core = new Core(directory, root);
  let app: Awaited<ReturnType<typeof createApp>>['app'] | undefined;
  try {
    await core.init();
    if (env.ELECTRON_RUN_AS_NODE !== '1') {
      try { await adoptDeviceVault(core); }
      catch (error) { console.warn(redactSensitive(error instanceof Error ? error.message : 'Não foi possível abrir o cofre.')); }
    }
    const created = await createApp(core, undefined, `http://127.0.0.1:${preferred}`, undefined, undefined, String(env.LOCALNEURON_DEVICE_NONCE || ''));
    app = created.app;
    const bound = await listenWithFallback(preferred, async port => {
      created.setOrigin(`http://127.0.0.1:${port}`);
      await created.app.listen({ host: '127.0.0.1', port });
    });
    const session = { url: `${bound.origin}/#session=${created.token}`, port: bound.port, preferred_port: preferred, fallback: bound.fallback, ...(bound.message ? { message: bound.message } : {}), started_at: Date.now() };
    writeFileSync(join(directory, 'session.json'), JSON.stringify(session), { mode: 0o600 });
    return { app: created.app, core, token: created.token, releaseLock, session, bound };
  } catch (error) {
    await app?.close().catch(() => {});
    await core.close().catch(() => {});
    releaseLock();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const directory = resolve(legacyEnv('DATA_DIR') || join(root, '.data'));
  try {
    const started = await openLocalServer(directory, root);
    console.log(`LocalNeuron local: ${started.bound.origin} — sessão no iniciador scripts/open.mjs`);
    if (started.bound.message) console.log(started.bound.message);
    const close = async () => { await started.app.close(); await started.core.close(); started.releaseLock(); process.exit(0); };
    process.on('exit', started.releaseLock);
    process.on('SIGINT', close); process.on('SIGTERM', close);
  } catch (error) {
    console.error(startupMessage(error));
    process.exit(1);
  }
  process.on('uncaughtException', error => { console.error(startupMessage(error)); process.exit(1); });
  process.on('unhandledRejection', error => { console.error(startupMessage(error)); });
}
