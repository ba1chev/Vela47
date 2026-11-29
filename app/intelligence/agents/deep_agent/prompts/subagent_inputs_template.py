SUBAGENT_INPUTS_TEMPLATE = (
    "Reports of the earlier steps your task builds on:\n\n"
    "{reports}\n\n"
)

SUBAGENT_INPUT_REPORT_TEMPLATE = (
    "Step {number} ({subagent_type}): {instruction}\n"
    "Report ({status}): {content}"
)
