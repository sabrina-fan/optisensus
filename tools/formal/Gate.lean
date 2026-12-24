-- The list contains the match flags after filtering by feature id.
def admits (rows : List Bool) : Bool :=
  !rows.isEmpty && (rows.filter (fun b => !b)).isEmpty

theorem gateSound (rows : List Bool) :
    admits rows = true ↔ rows ≠ [] ∧ ∀ b ∈ rows, b = true := by
  simp [admits, List.isEmpty_iff, List.filter_eq_nil_iff]

#print axioms gateSound
