## How to Use Custom Workflows

Download the workflow guide file and hand that file to an ai chatbot. Then tell the chatbot something like:

"Read the workflow_guide.md and create a custom workflow called 'compare CSVs' that uses two sources with the same header, and outputs two tables, one with all of the rows that are unique, and one with all of the rows thare are "in both". Allow the user to select which columns should count towards a unique row, and which columns to include in the output tables. These should be checkboxes next to each column name in a scrollable list" 

This kind of vague prompt along with the workflow_guide.md should be enough context for the robot to deliver a working compare-csv.ts workflow file. Then download that file and install it here. You can pin any custom workflows to your sidebar for ease of use.