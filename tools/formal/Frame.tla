--------------------------- MODULE Frame ---------------------------
EXTENDS Naturals, FiniteSets
VARIABLES phase, owner, remote, calls, billed, released, revoked, leaked, retries
vars == <<phase,owner,remote,calls,billed,released,revoked,leaked,retries>>
Init == /\ phase = "outbox" /\ owner = {} /\ remote = "none"
        /\ calls = 0 /\ billed = 0 /\ released = 0
        /\ revoked = FALSE /\ leaked = FALSE /\ retries = 0

Deliver == /\ phase = "outbox" /\ phase' = "queued"
           /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,retries>>
Claim == /\ phase = "queued" /\ owner = {}
         /\ \E w \in {1,2}: owner' = owner \cup {w}
         /\ UNCHANGED <<phase,remote,calls,billed,released,revoked,leaked,retries>>
Crash == /\ owner # {} /\ owner' = {}
         /\ UNCHANGED <<phase,remote,calls,billed,released,revoked,leaked,retries>>
Send == /\ phase = "queued" /\ owner # {}
        /\ phase' = "unknown" /\ owner' = {}
        /\ remote' \in {"none","running"}
        /\ calls' = IF remote' = "running" THEN calls + 1 ELSE calls
        /\ UNCHANGED <<billed,released,revoked,leaked,retries>>
Lookup == /\ phase = "unknown" /\ remote # "none" /\ phase' = "active"
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,retries>>
Absent == /\ phase = "unknown" /\ remote = "none" /\ retries = 0
          /\ phase' = "outbox" /\ retries' = 1
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked>>
Cancel == /\ phase \in {"unknown","active"} /\ phase' = "cancelling"
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,retries>>
Finish == /\ remote = "running" /\ remote' \in {"succeeded","failed"}
          /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,retries>>
Confirm == /\ phase = "cancelling" /\ remote \in {"running","none"}
           /\ remote' = "cancelled"
           /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,retries>>
Reject == /\ phase = "unknown" /\ remote = "none" /\ retries = 1
          /\ remote' = "failed"
          /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,retries>>
Final == {"succeeded","failed","cancelled"}
Settle == /\ phase \in {"active","cancelling"} /\ remote \in Final
          /\ phase' = remote
          /\ billed' = IF remote = "succeeded" THEN billed + 1 ELSE billed
          /\ released' = IF remote # "succeeded" THEN released + 1 ELSE released
          /\ UNCHANGED <<owner,remote,calls,revoked,leaked,retries>>
Revoke == /\ ~revoked /\ revoked' = TRUE
          /\ UNCHANGED <<phase,owner,remote,calls,billed,released,leaked,retries>>
Sign == /\ phase = "succeeded" /\ ~revoked /\ leaked' = revoked
        /\ UNCHANGED <<phase,owner,remote,calls,billed,released,revoked,retries>>
Replay == /\ phase \in Final /\ UNCHANGED vars
Next == Deliver \/ Claim \/ Crash \/ Send \/ Lookup \/ Absent \/ Cancel
        \/ Finish \/ Confirm \/ Reject \/ Settle \/ Revoke \/ Sign \/ Replay
Spec == Init /\ [][Next]_vars /\ WF_vars(Deliver) /\ WF_vars(Claim)
        /\ SF_vars(Send) /\ WF_vars(Lookup) /\ WF_vars(Absent) /\ WF_vars(Reject)
        /\ WF_vars(Finish) /\ WF_vars(Confirm) /\ WF_vars(Settle)
SingleOwner == Cardinality(owner) <= 1
NoResubmit == calls <= 1
Conservation == billed + released = (IF phase \in Final THEN 1 ELSE 0)
Consistent == phase \in Final => phase = remote
NoLateCharge == phase = "cancelled" => billed = 0
NoNewGrant == ~leaked
Converges == <>(phase \in Final)
=====================================================================
