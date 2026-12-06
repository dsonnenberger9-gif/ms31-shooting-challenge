// Set the registered Google Cast custom receiver application ID before enabling.
export const castAppId = '';
export const castNamespace = 'urn:x-cast:de.ms31.scoreboard';
export function initCast(){
 if(!castAppId)return Promise.resolve(false);
 return new Promise(resolve=>{
 window.__onGCastApiAvailable=available=>{
 if(!available){resolve(false);return;}
 cast.framework.CastContext.getInstance().setOptions({receiverApplicationId:castAppId,autoJoinPolicy:chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED});resolve(true);
 };
 const script=document.createElement('script');script.src='https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';script.onerror=()=>resolve(false);document.head.append(script);
 });
}
export async function connectCast(){return cast.framework.CastContext.getInstance().requestSession();}
export function sendCast(state){const session=window.cast?.framework?.CastContext.getInstance().getCurrentSession();if(session)session.sendMessage(castNamespace,state).catch(()=>{});}
