-- Build an already-existing v1 session for compatibility tests. Not packaged with the application.
DO $$ BEGIN
    IF current_database() <> 'scamguard_migration_test' THEN RAISE EXCEPTION 'Disposable test database required'; END IF;
END $$;
CREATE FUNCTION test_legacy_session(case_key uuid, login text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
    c scenario_case;
    owner_id uuid;
    sid uuid := gen_random_uuid();
    st jsonb;
    variants jsonb;
    messages jsonb;
    response jsonb;
BEGIN
    SELECT * INTO STRICT c FROM scenario_case WHERE case_id=case_key AND NOT (content ? 'contentVersion');
    SELECT user_id INTO STRICT owner_id FROM app_user WHERE login_id=login;
    SELECT jsonb_object_agg(item->>'id', options -> (floor(random()*jsonb_array_length(options))::int)) INTO variants
    FROM jsonb_array_elements(c.content->'messages' || (c.content->'questions') || (c.content->'phoneInquiries')) item
    CROSS JOIN LATERAL (SELECT coalesce(item->'textVariants',item->'answerVariants') AS options) v;
    st := c.content->'initialState' || jsonb_build_object('selectedVariants',variants);
    INSERT INTO play_session(session_id,case_id,user_id) VALUES(sid,case_key,owner_id);
    IF c.scenario_id='SIDE' THEN
        st := st || jsonb_build_object('withdrawalPolicy',c.content->'withdrawalPolicy');
        INSERT INTO session_settlement(session_id,settlement_id,task_id,settlement_status,paid_amount)
        SELECT sid,v->>'id',v->>'taskId',v->>'settlementStatus',(v->>'paidAmount')::int
        FROM jsonb_array_elements(c.content->'settlements') v;
    END IF;
    INSERT INTO play_session_state(session_id,current_step_id,state_data) VALUES(sid,st->>'currentStepId',st);
    SELECT jsonb_agg(jsonb_build_object('id',m->'id','senderId',m->'senderId','channel',m->'channel',
               'sentAt',m->'sentAt','text',variants->(m->>'id'))) INTO messages
    FROM jsonb_array_elements(c.content->'messages') m WHERE st->'unlockedMessageIds' ? (m->>'id');
    response := jsonb_build_object('sessionId',sid,'scenarioId',c.scenario_id,'currentStepId',st->'currentStepId',
                  'messages',messages) || (c.content->'scenarioData');
    IF c.scenario_id='SIDE' THEN
        response := response || jsonb_build_object('unlockedTaskIds',st->'unlockedTaskIds',
                      'withdrawalPolicy',st->'withdrawalPolicy','settlements',c.content->'settlements');
    END IF;
    RETURN response;
END $$;
