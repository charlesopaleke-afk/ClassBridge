import { resolveSchoolAccess, requirePermission } from "./authorization.mjs";
const EDITABLE=new Set(["draft","changes_requested","reopened"]);
const KEYS=new Set(["studentId","componentId","status","scoreValue"]);
export function authorizeScoreEntry({access,sheet,teacherAssignments=[]}){
 const permission=requirePermission(access,"results:enter_scores");if(!permission.allowed)return permission;
 if(!sheet||sheet.school_id!==access.schoolId)return{allowed:false,reason:"result_sheet_not_found"};
 if(!EDITABLE.has(sheet.status))return{allowed:false,reason:"result_sheet_locked"};
 if(access.role==="teacher"&&!teacherAssignments.some(a=>a.school_id===sheet.school_id&&a.teacher_membership_id===access.membershipId&&a.academic_session_id===sheet.academic_session_id&&a.class_id===sheet.class_id&&a.subject_id===sheet.subject_id&&(a.class_arm_id==null||a.class_arm_id===sheet.class_arm_id)))return{allowed:false,reason:"teacher_assignment_required"};
 return{allowed:true,schoolId:access.schoolId,membershipId:access.membershipId};
}
export function validateScoreEntries({entries,components,enrolledStudentIds,maxEntries=100}){
 if(!Array.isArray(entries)||!entries.length)return{valid:false,reason:"entries_required"};if(entries.length>maxEntries)return{valid:false,reason:"too_many_entries"};
 const cm=new Map(components.map(c=>[c.id,c])),enrolled=new Set(enrolledStudentIds),seen=new Set(),counts={scored:0,missing:0,absent:0,exempt:0},normalized=[];
 for(const e of entries){if(!e||typeof e!=="object"||Array.isArray(e))return{valid:false,reason:"invalid_entry"};if(Object.keys(e).some(k=>!KEYS.has(k)))return{valid:false,reason:"unexpected_entry_field"};
 const{studentId,componentId,status,scoreValue}=e;if(typeof studentId!=="string"||!studentId||typeof componentId!=="string"||!componentId)return{valid:false,reason:"invalid_entry_scope"};
 const key=studentId+"|"+componentId;if(seen.has(key))return{valid:false,reason:"duplicate_score_entry"};seen.add(key);if(!enrolled.has(studentId))return{valid:false,reason:"student_not_enrolled_in_result_scope"};
 const c=cm.get(componentId);if(!c)return{valid:false,reason:"component_not_in_result_template"};if(!Object.hasOwn(counts,status))return{valid:false,reason:"invalid_score_status"};
 if(status==="scored"){if(typeof scoreValue!=="number"||!Number.isFinite(scoreValue)||scoreValue<0||scoreValue>c.max_score)return{valid:false,reason:"score_out_of_range"};normalized.push({studentId,componentId,status,scoreValue});}
 else{if(scoreValue!==undefined&&scoreValue!==null&&scoreValue!=="")return{valid:false,reason:"non_scored_status_must_not_have_value"};normalized.push({studentId,componentId,status,scoreValue:null});}counts[status]++;}
 return{valid:true,entries:normalized,counts};
}
/** profileId must come from a validated server-side session; no client school, role or membership claims are accepted. */
export async function saveResultScoreBatch({db,profileId,sheetId,entries,requestId=null,now=new Date().toISOString(),idFactory=()=>crypto.randomUUID()}){
 if(!db||typeof profileId!=="string"||!profileId||typeof sheetId!=="string"||!sheetId)return{ok:false,status:401,error:"unauthorized"};
 const sheet=await db.prepare("SELECT id, school_id, academic_session_id, academic_term_id, class_id, class_arm_id, subject_id, assessment_template_id, status FROM result_sheets WHERE id = ? LIMIT 1").bind(sheetId).first();
 if(!sheet)return{ok:false,status:404,error:"result_sheet_not_found"};
 const school=await db.prepare("SELECT status FROM schools WHERE id = ? LIMIT 1").bind(sheet.school_id).first();if(!school||school.status!=="active")return{ok:false,status:403,error:"school_unavailable"};
 const mr=await db.prepare("SELECT id, school_id, profile_id, role, status FROM school_memberships WHERE profile_id = ? AND school_id = ?").bind(profileId,sheet.school_id).all();
 const memberships=mr.results||[],access=resolveSchoolAccess({profileId,schoolId:sheet.school_id,memberships});
 const ar=access.allowed&&access.role==="teacher"?await db.prepare("SELECT school_id, teacher_membership_id, academic_session_id, class_id, class_arm_id, subject_id FROM teacher_assignments WHERE school_id = ? AND teacher_membership_id = ? AND academic_session_id = ? AND class_id = ? AND subject_id = ? AND (class_arm_id IS NULL OR class_arm_id = ?)").bind(sheet.school_id,access.membershipId,sheet.academic_session_id,sheet.class_id,sheet.subject_id,sheet.class_arm_id).all():{results:[]};
 const auth=authorizeScoreEntry({access,sheet,teacherAssignments:ar.results||[]});if(!auth.allowed)return{ok:false,status:auth.reason==="result_sheet_locked"?409:403,error:auth.reason};
 if(!Array.isArray(entries)||!entries.length||entries.length>100)return{ok:false,status:400,error:entries?.length>100?"too_many_entries":"entries_required"};
 const[cr,er]=await Promise.all([
 db.prepare("SELECT id, max_score FROM assessment_components WHERE school_id = ? AND assessment_template_id = ? ORDER BY sequence_number").bind(sheet.school_id,sheet.assessment_template_id).all(),
 db.prepare("SELECT student_id FROM student_enrolments WHERE school_id = ? AND academic_session_id = ? AND class_id = ? AND (? IS NULL OR class_arm_id = ?) AND admission_status IN ('enrolled','promoted','repeated')").bind(sheet.school_id,sheet.academic_session_id,sheet.class_id,sheet.class_arm_id,sheet.class_arm_id).all()]);
 const checked=validateScoreEntries({entries,components:cr.results||[],enrolledStudentIds:(er.results||[]).map(x=>x.student_id)});if(!checked.valid)return{ok:false,status:400,error:checked.reason};
 const metadata=JSON.stringify({entry_count:checked.entries.length,status_counts:checked.counts});
 const statements=checked.entries.map(e=>db.prepare("INSERT INTO student_scores (id, school_id, result_sheet_id, student_id, assessment_component_id, score_value, score_status, teacher_remark, updated_by_membership_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?) ON CONFLICT (result_sheet_id, student_id, assessment_component_id) DO UPDATE SET score_value=excluded.score_value, score_status=excluded.score_status, teacher_remark=NULL, updated_by_membership_id=excluded.updated_by_membership_id, updated_at=excluded.updated_at").bind(idFactory(),sheet.school_id,sheet.id,e.studentId,e.componentId,e.scoreValue,e.status,auth.membershipId,now));
 statements.push(db.prepare("INSERT INTO result_events (id,school_id,result_sheet_id,actor_membership_id,event_type,from_status,to_status,metadata_json,created_at) VALUES (?,?,?,?,'score_saved',?,?,?,?)").bind(idFactory(),sheet.school_id,sheet.id,auth.membershipId,sheet.status,sheet.status,metadata,now));
 statements.push(db.prepare("INSERT INTO audit_logs (id,school_id,actor_membership_id,action,entity_type,entity_id,request_id,metadata_json,created_at) VALUES (?,?,?,'result.scores_saved','result_sheet',?,?,?,?)").bind(idFactory(),sheet.school_id,auth.membershipId,sheet.id,requestId,metadata,now));
 await db.batch(statements);return{ok:true,status:200,saved:checked.entries.length,counts:checked.counts,resultSheetId:sheet.id};
}
