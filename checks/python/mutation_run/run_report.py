from checks.python.mutation_run.file_scores import FileScore, NoEarlierScore, Score
from checks.python.mutation_run.run_results import Failed, Graded, NothingToGrade, Survivor


def run_report(result: Graded | NothingToGrade | Failed) -> str:
    match result:
        case Failed(reason, output):
            return f"Mutation run failed: {reason}\n{output}".rstrip()
        case NothingToGrade(reason):
            return f"Nothing to grade: {reason}"
        case Graded(caught, survivors, files) as graded:
            total = caught + len(survivors)
            score = f"Mutation score: {int(graded.score)}% ({caught} of {total} mutants caught)"
            scores = "\n".join(map(_file_score, files))
            blocks = [score, scores, *map(_survivor, survivors), *_earlier_failures(files)]
            return "\n\n".join(filter(None, blocks))


def _file_score(score: FileScore) -> str:
    match score.before:
        case Score() as before:
            earlier = f"before the change {_percentage(before)}"
        case NoEarlierScore(reason):
            earlier = f"no earlier score: {reason}"
    return f"{score.file}: {_percentage(score.now)}, {earlier}"


def _percentage(score: Score) -> str:
    return f"{score.caught * 100 // score.total}% ({score.caught} of {score.total})"


def _earlier_failures(files: tuple[FileScore, ...]) -> list[str]:
    outputs = [
        f"No earlier score: {file.before.reason}\n{file.before.output}".rstrip()
        for file in files
        if isinstance(file.before, NoEarlierScore) and file.before.output
    ]
    return list(dict.fromkeys(outputs))


def _survivor(survivor: Survivor) -> str:
    missed = "no test caught this" if survivor.reached else "no test runs this"
    age = {True: " (new)", False: " (old)", None: ""}[survivor.new]
    return f"{survivor.file}:{survivor.line} {missed}{age}\n{survivor.diff}"
