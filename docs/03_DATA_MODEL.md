# Proposed data model (not migrated yet)
SQLite with foreign keys, schema migrations and transactions.
- workspaces(id,name,policy_json); roots(id,workspace_id,canonical_path,role,granted_at,revoked_at)
- projects(id,workspace_id,name,slug,template_json); project_aliases(project_id,alias)
- files(id,workspace_id,root_id,relative_path,sha256,size,mtime,state); unique root/path, index hash
- document_versions(id,file_id,logical_document_id,version_label); extracted_content(file_id,parser_version,text,status)
- jobs(id,file_id,state,attempts,next_attempt_at,error_code); classifications(id,file_id,project_id,evidence_json,provider,score)
- action_plans(id,workspace_id,file_id,source_hash,actions_json,status,policy_version); executions(id,plan_id,state,manifest_json)
- audit_events(id,workspace_id,execution_id,event_type,created_at,metadata_json); feedback_rules(id,project_id,rule_json,enabled)
- provider_settings(id,workspace_id,provider,model,credential_ref,budget_json)
Content index and logs are workspace-scoped; credentials never in SQLite. Crash recovery reconciles pending journal entries against source/destination identities. Schema must be tested before claiming storage support.
