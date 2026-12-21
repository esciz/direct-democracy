import {topics,type Topic,topicHref} from "./topics";

export const organizeHref=(topic:Topic)=>"/issues/tracker/"+topic.id+"/organize?communityId="+topic.communityId;
export function actionPaths(topic:Topic){
  const params="?"+new URLSearchParams({communityId:topic.communityId,issue:topic.id});
  return {
    organize:organizeHref(topic),groups:"/groups"+params,discussions:"/discussions"+params,
    debates:"/debates"+params,create:"/petitions/create?issue="+topic.id,
    petitions:"/petitions/issues/"+topic.id+"?communityId="+topic.communityId,
  };
}

// Only exact destinations assembled from known issue records can be carried
// through sign-in. No caller-supplied host, query string or arbitrary fragment.
export function issueDestination(value:string){
  if(value==="/issues/tracker?view=following" || value==="/issues/tracker")return value;
  for(const t of topics){
    const {organize,petitions,create}=actionPaths(t);
    if([topicHref(t),organize,organize+"#comment",create,petitions].includes(value))return value;
  }
  return null;
}
