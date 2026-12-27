from pathlib import Path

from tests.open_blockers.dsl import given, then, when


def test_when_the_ticket_has_open_blockers_it_is_refused_naming_them(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    given.it_will_be_blocked_by(ticket, 3)
    given.it_will_be_blocked_by(ticket, 4, state="closed")
    given.it_will_be_blocked_by(ticket, 5, repo="acme/infra")
    when.implement_is_requested(ticket)
    then.it_was_refused_naming(ticket, "acme/app#3", "acme/infra#5")


def test_when_every_blocker_is_closed_it_proceeds(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    given.it_will_be_blocked_by(ticket, 3, state="closed")
    when.implement_is_requested(ticket)
    then.it_proceeded(ticket)


def test_when_the_ticket_has_no_blockers_it_proceeds(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    when.implement_is_requested(ticket)
    then.it_proceeded(ticket)


def test_when_the_open_blocker_is_on_a_later_page_it_is_refused(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    given.it_will_be_blocked_by(ticket, 3, state="closed")
    given.the_next_blockers_will_be_on_another_page(ticket)
    given.it_will_be_blocked_by(ticket, 4)
    when.implement_is_requested(ticket)
    then.it_was_refused_naming(ticket, "acme/app#4")


def test_when_the_blockers_cannot_be_read_it_fails_with_the_error(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    given.the_blockers_lookup_will_fail(ticket, "gh: Server Error (HTTP 502)")
    when.implement_is_requested(ticket)
    then.it_failed_with(ticket, "::error::could not read the ticket's blockers: gh: Server Error")


def test_when_the_refusal_cannot_be_posted_it_fails_with_the_error(tmp_path: Path) -> None:
    ticket = given.a_ticket(tmp_path)
    given.it_will_be_blocked_by(ticket, 3)
    given.commenting_will_fail(ticket, "gh: Forbidden (HTTP 403)")
    when.implement_is_requested(ticket)
    then.it_failed_with(ticket, "gh: Forbidden (HTTP 403)")
