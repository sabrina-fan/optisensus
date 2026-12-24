--------------------------- MODULE Frame ---------------------------
EXTENDS Naturals, FiniteSets
VARIABLES phase, owner, remote, calls, billed, released, revoked, leaked, authorized, retries
vars == <<phase,owner,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Init == /\ phase = "outbox" /\ owner = {} /\ remote = "none"
        /\ calls = 0 /\ billed = 0 /\ released = 0
        /\ revoked = FALSE /\ leaked = FALSE /\ authorized = FALSE /\ retries = 0

Deliver == /\ phase = "outbox" /\ phase' = "queued"
           /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Claim == /\ phase = "queued" /\ owner = {}
         /\ \E w \in {1,2}: owner' = owner \cup {w}
         /\ UNCHANGED <<phase,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Crash == /\ owner # {} /\ owner' = {}
         /\ UNCHANGED <<phase,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Send == /\ phase = "queued" /\ owner # {}
        /\ phase' = "unknown" /\ owner' = {}
        /\ remote' \in {"none","running"}
        /\ calls' = IF remote' = "running" THEN calls + 1 ELSE calls
        /\ UNCHANGED <<billed,released,revoked,leaked,authorized,retries>>
Lookup == /\ phase = "unknown" /\ remote # "none" /\ phase' = "active"
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Absent == /\ phase = "unknown" /\ remote = "none" /\ retries = 0
          /\ phase' = "outbox" /\ retries' = 1
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,authorized>>
Cancel == /\ phase \in {"unknown","active"} /\ phase' = "cancelling"
          /\ UNCHANGED <<owner,remote,calls,billed,released,revoked,leaked,authorized,retries>>
Finish == /\ remote = "running" /\ remote' \in {"succeeded","failed"}
          /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,authorized,retries>>
Confirm == /\ phase = "cancelling" /\ remote \in {"running","none"}
           /\ remote' = "cancelled"
           /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,authorized,retries>>
Reject == /\ phase = "unknown" /\ remote = "none" /\ retries = 1
          /\ remote' = "failed"
          /\ UNCHANGED <<phase,owner,calls,billed,released,revoked,leaked,authorized,retries>>
Final == {"succeeded","failed","cancelled"}
Settle == /\ phase \in {"active","cancelling"} /\ remote \in Final
          /\ phase' = remote
          /\ billed' = IF remote = "succeeded" THEN billed + 1 ELSE billed
          /\ released' = IF remote # "succeeded" THEN released + 1 ELSE released
          /\ UNCHANGED <<owner,remote,calls,revoked,leaked,authorized,retries>>
Revoke == /\ ~revoked /\ revoked' = TRUE
          /\ UNCHANGED <<phase,owner,remote,calls,billed,released,leaked,authorized,retries>>
Authorize == /\ phase = "succeeded" /\ ~revoked /\ ~authorized
             /\ authorized' = TRUE
             /\ UNCHANGED <<phase,owner,remote,calls,billed,released,revoked,leaked,retries>>
Sign == /\ authorized /\ ~revoked /\ leaked' = revoked /\ authorized' = FALSE
        /\ UNCHANGED <<phase,owner,remote,calls,billed,released,revoked,retries>>
\* A delayed original submission wins the same key before retry delivery.
\* Atomic key deduplication is assumed. False 204 is a negative mutation,
\* not a guarantee about distributed storage or delivery.
LateAccept == /\ phase \in {"outbox","queued","unknown"} /\ retries = 1 /\ remote = "none"
              /\ phase' = "active" /\ owner' = {} /\ remote' = "running" /\ calls' = calls + 1
              /\ UNCHANGED <<billed,released,revoked,leaked,authorized,retries>>
Replay == /\ phase \in Final /\ UNCHANGED vars
Next == Deliver \/ Claim \/ Crash \/ Send \/ Lookup \/ Absent \/ Cancel
        \/ Finish \/ Confirm \/ Reject \/ Settle \/ Revoke \/ Authorize \/ Sign \/ LateAccept \/ Replay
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
